export type UpdateStatus =
  | "up-to-date"
  | "outdated"
  | "unpinned"
  | "unavailable"
  | "not-published"
  | "unknown";

const UNPINNED_REFS = new Set(["", "unpinned", "latest", "head", "main", "master", "*", "unknown"]);

/** A ref that cannot be compared to a registry version. */
export function isUnpinnedRef(ref: string | undefined): boolean {
  return ref === undefined || UNPINNED_REFS.has(ref.trim().toLowerCase());
}

/**
 * Compare two versions; returns null when either side is not parseable semver. A prerelease sorts below
 * its release (0.34.0-preview.1 < 0.34.0), and prereleases of one version compare by their dot-separated
 * identifiers (preview.2 > preview.1), as semver orders them.
 */
export function compareSemver(left: string, right: string): number | null {
  const a = parseSemver(left);
  const b = parseSemver(right);
  if (a === null || b === null) return null;
  for (let index = 0; index < 3; index += 1) {
    const x = a.core[index] ?? 0;
    const y = b.core[index] ?? 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  if (!a.pre.length || !b.pre.length) return a.pre.length === b.pre.length ? 0 : a.pre.length ? -1 : 1;
  for (let index = 0; index < Math.max(a.pre.length, b.pre.length); index += 1) {
    const x = a.pre[index];
    const y = b.pre[index];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) { if (Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1; continue; }
    if (xn !== yn) return xn ? -1 : 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

function parseSemver(value: string): { core: [number, number, number]; pre: string[] } | null {
  const match = value.trim().replace(/^v/i, "").match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!match) return null;
  return { core: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] ? match[4].split(".") : [] };
}

/** The npm dist-tag a prerelease is published under: "preview" for 0.34.0-preview.1; undefined for a release. */
export function prereleaseChannel(version: string | undefined): string | undefined {
  const match = version?.trim().replace(/^v/i, "").match(/^\d+\.\d+\.\d+-([A-Za-z][0-9A-Za-z-]*)/);
  return match ? match[1]!.toLowerCase() : undefined;
}

/** The newer of two published versions (either may be missing). */
export function newerVersion(a: string | undefined, b: string | undefined): string | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  const c = compareSemver(a, b);
  return c !== null && c < 0 ? b : a;
}

export function versionStatus(current: string | undefined, latest: string | undefined): UpdateStatus {
  if (latest === undefined) return "unavailable";
  if (current === undefined) return "unknown";
  const comparison = compareSemver(current, latest);
  if (comparison === null) return "unknown";
  return comparison < 0 ? "outdated" : "up-to-date";
}
