#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import fs from "node:fs";

const run = (command, args, options = {}) => {
  const output = execFileSync(command, args, {
    encoding: "utf8",
    stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
    ...options,
  });
  return typeof output === "string" ? output.trim() : "";
};

const fail = (message) => {
  console.error(`release: ${message}`);
  process.exit(1);
};

// --preview: publish a preview build (0.34.0-preview.1) under the npm dist-tag `preview`; `psyclaw update` on a
// normal install only follows `latest`, so it never installs a preview. Without the flag: a patch release, or,
// when the current version is a preview, the release it previews (0.34.0-preview.3 → 0.34.0).
const preview = process.argv.includes("--preview");

const branch = run("git", ["branch", "--show-current"], { capture: true });
if (!branch || branch === "HEAD") fail("必须在命名分支上发布，不能在 detached HEAD 上运行");

const status = run("git", ["status", "--short"], { capture: true });
const trackedChanges = status
  .split("\n")
  .filter(Boolean)
  .filter((line) => !line.startsWith("??"));
if (trackedChanges.length === 0 && !preview) fail("没有已跟踪文件的变更；未跟踪文件不会被自动加入发布");

const packageJson = JSON.parse(fs.readFileSync("package.json", "utf8"));
const parsed = packageJson.version.match(/^(\d+)\.(\d+)\.(\d+)(?:-preview\.(\d+))?$/);
if (!parsed) fail(`无法解析版本号: ${packageJson.version}`);
const [major, minor, patch] = parsed.slice(1, 4).map(Number);
const previewNumber = parsed[4] === undefined ? undefined : Number(parsed[4]);
const previousVersion = packageJson.version;
const nextVersion = preview
  ? previewNumber === undefined ? `${major}.${minor + 1}.0-preview.1` : `${major}.${minor}.${patch}-preview.${previewNumber + 1}`
  : previewNumber === undefined ? `${major}.${minor}.${patch + 1}` : `${major}.${minor}.${patch}`;

run("npm", ["version", nextVersion, "--no-git-tag-version", "--allow-same-version"]);
// package.json.psyclaw apiVersion is the package's major.minor (check:branding enforces it): a preview of the
// next minor (0.33.1 → 0.34.0-preview.1) moves it too. The 0.34.0-preview.1 tag failed CI on exactly this.
const governancePath = "package.json.psyclaw";
const governanceText = fs.readFileSync(governancePath, "utf8");
const nextApi = nextVersion.split(".").slice(0, 2).join(".");
if (JSON.parse(governanceText).apiVersion !== nextApi) {
  // Change only that value, so the file keeps its layout.
  fs.writeFileSync(governancePath, governanceText.replace(/("apiVersion"\s*:\s*")[^"]*(")/, `$1${nextApi}$2`));
}
const readmePath = "README.md";
const readme = fs.readFileSync(readmePath, "utf8");
// A preview leaves the README's install instructions on the release.
if (preview) {
  // nothing to change
} else if (readme.includes(previousVersion)) {
  fs.writeFileSync(readmePath, readme.replaceAll(previousVersion, nextVersion));
} else if (!readme.includes("psyclaw@latest")) {
  fail(`README.md 未包含当前版本 ${previousVersion}，也未使用 psyclaw@latest`);
}
const changelogPath = "CHANGELOG.md";
const changelog = fs.readFileSync(changelogPath, "utf8");
const releaseNotes = (process.env.RELEASE_NOTES || "Updated PsyClaw research workflow and integrations.")
  .split("|")
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => `- ${line}`)
  .join("\n");
const releaseDate = new Date().toISOString().slice(0, 10);
const changelogEntry = `## ${nextVersion} - ${releaseDate}${preview ? "（预览版，npm install -g psyclaw@preview）" : ""}\n\n${releaseNotes}\n\n`;
if (!changelog.startsWith("# Changelog\n\n")) fail("CHANGELOG.md 缺少标准标题");
fs.writeFileSync(changelogPath, changelog.replace("# Changelog\n\n", `# Changelog\n\n${changelogEntry}`));

run("git", ["add", "-u"]);
run("git", ["add", "package.json", governancePath, readmePath, changelogPath]);
const tag = `v${nextVersion}`;
const subject = process.env.RELEASE_MESSAGE || `release: psyclaw ${nextVersion}`;
run("git", ["commit", "-m", subject]);
run("git", ["tag", "-a", tag, "-m", tag]);
run("git", ["push", "origin", branch]);
run("git", ["push", "origin", tag]);

console.log(`release: pushed ${branch} and ${tag}`);
console.log(preview
  ? "release: GitHub Actions will publish this preview under the npm dist-tag `preview` (latest unchanged); install with npm install -g psyclaw@preview"
  : "release: GitHub Actions will run platform checks and publish the npm package");
