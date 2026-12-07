/**
 * Lightweight background update check on interactive startup.
 * Caches the last check timestamp for 12 hours in `<agentDir>/update-check.json`,
 * uses a 3 s timeout, and fails silently when offline.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { compareSemver, newerVersion, prereleaseChannel } from "./status.js";

const CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 3_000;

interface UpdateCheckCache {
  checkedAt: number;
  latest?: string;
}

async function fetchNpmTag(tag: string): Promise<string | undefined> {
  try {
    const res = await fetch(`https://registry.npmjs.org/psyclaw/${encodeURIComponent(tag)}`, {
      headers: { Accept: "application/vnd.npm.install-v1+json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return undefined;
    const data = (await res.json()) as { version?: unknown };
    return typeof data.version === "string" ? data.version.trim() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Returns the newer published version if one exists, else undefined.
 * Never throws; never blocks startup if called in the background.
 */
export async function checkStartupUpdate(currentVersion: string, agentDir: string): Promise<string | undefined> {
  if (!currentVersion || currentVersion === "0.0.0") return undefined;
  const cachePath = join(agentDir, "update-check.json");
  const now = Date.now();
  try {
    const cached = JSON.parse(await readFile(cachePath, "utf8")) as UpdateCheckCache;
    if (typeof cached.checkedAt === "number" && now - cached.checkedAt < CHECK_INTERVAL_MS) {
      if (cached.latest) {
        const cmp = compareSemver(currentVersion, cached.latest);
        return cmp !== null && cmp < 0 ? cached.latest : undefined;
      }
      return undefined;
    }
  } catch { /* no cache yet */ }

  const channel = prereleaseChannel(currentVersion);
  const [stable, pre] = await Promise.all([
    fetchNpmTag("latest"),
    channel ? fetchNpmTag(channel) : Promise.resolve(undefined),
  ]);
  const latest = newerVersion(stable, pre);
  try {
    await mkdir(dirname(cachePath), { recursive: true });
    await writeFile(cachePath, JSON.stringify({ checkedAt: now, ...(latest ? { latest } : {}) }), "utf8");
  } catch { /* non-fatal */ }

  if (!latest) return undefined;
  const cmp = compareSemver(currentVersion, latest);
  return cmp !== null && cmp < 0 ? latest : undefined;
}
