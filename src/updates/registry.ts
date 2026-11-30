/**
 * Injectable registry clients. Network access is opt-in and every failure
 * resolves to `undefined` (never throws), so callers stay offline-safe and the
 * report simply marks the item unavailable/not-published.
 */

/** The latest official Pi release as reported by pi.dev. */
export interface PiRelease {
  version: string;
  packageName?: string;
  note?: string;
}

export interface RegistryClient {
  /** The version an npm dist-tag points at (default latest; e.g. preview for preview builds). */
  latestNpm(packageName: string, tag?: string): Promise<string | undefined>;
  npmDependencies(packageName: string, version: string): Promise<Record<string, string> | undefined>;
  latestPypi(packageName: string): Promise<string | undefined>;
  latestPiRelease(): Promise<PiRelease | undefined>;
}

const REQUEST_TIMEOUT_MS = 8000;
const PI_LATEST_VERSION_URL = "https://pi.dev/api/latest-version";
const DEFAULT_NPM_REGISTRY = "https://registry.npmjs.org";
const DEFAULT_PYPI_JSON = "https://pypi.org/pypi";

export interface HttpRegistryOptions {
  fetchFn?: typeof fetch;
  /** Base URL without trailing slash, e.g. https://registry.npmmirror.com */
  npmRegistry?: string;
  /**
   * PyPI JSON API prefix without package segment.
   * Official: https://pypi.org/pypi
   * Tencent mirror: https://mirrors.cloud.tencent.com/pypi/web/json
   */
  pypiJsonBase?: string;
}

export function createHttpRegistry(
  fetchFnOrOptions: typeof fetch | HttpRegistryOptions = fetch,
): RegistryClient {
  const options: HttpRegistryOptions = typeof fetchFnOrOptions === "function"
    ? { fetchFn: fetchFnOrOptions }
    : fetchFnOrOptions;
  const fetchFn = options.fetchFn ?? fetch;
  const npmRegistry = (options.npmRegistry ?? DEFAULT_NPM_REGISTRY).replace(/\/$/, "");
  const pypiJsonBase = (options.pypiJsonBase ?? DEFAULT_PYPI_JSON).replace(/\/$/, "");

  return {
    async latestNpm(packageName: string, tag = "latest"): Promise<string | undefined> {
      try {
        // Read dist-tags from the package document, not GET /<name>/<tag>: on registry.npmjs.org that tag
        // endpoint kept answering 0.34.0-preview.2 for over half an hour after preview.3 was tagged.
        const response = await fetchFn(
          `${npmRegistry}/${encodeURIComponent(packageName)}`,
          {
            headers: { accept: "application/vnd.npm.install-v1+json" },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          },
        );
        if (!response.ok) return undefined;
        const body = await response.json() as { "dist-tags"?: Record<string, unknown> };
        const version = body["dist-tags"]?.[tag];
        return typeof version === "string" && version.trim() ? version.trim() : undefined;
      } catch {
        return undefined;
      }
    },
    async npmDependencies(packageName: string, version: string): Promise<Record<string, string> | undefined> {
      try {
        const response = await fetchFn(
          `${npmRegistry}/${encodeURIComponent(packageName)}/${encodeURIComponent(version)}`,
          { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
        );
        if (!response.ok) return undefined;
        const body = await response.json() as { dependencies?: unknown };
        if (!body.dependencies || typeof body.dependencies !== "object" || Array.isArray(body.dependencies)) return undefined;
        const dependencies: Record<string, string> = {};
        for (const [name, value] of Object.entries(body.dependencies)) {
          if (typeof value === "string" && value.trim()) dependencies[name] = value.trim();
        }
        return dependencies;
      } catch {
        return undefined;
      }
    },
    async latestPypi(packageName: string): Promise<string | undefined> {
      try {
        const response = await fetchFn(
          `${pypiJsonBase}/${encodeURIComponent(packageName)}/json`,
          { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
        );
        if (!response.ok) return undefined;
        const body = await response.json() as { info?: { version?: unknown } };
        const version = body.info?.version;
        return typeof version === "string" && version.trim() ? version.trim() : undefined;
      } catch {
        return undefined;
      }
    },
    async latestPiRelease(): Promise<PiRelease | undefined> {
      try {
        const response = await fetchFn(PI_LATEST_VERSION_URL, {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) return undefined;
        const body = await response.json() as { version?: unknown; packageName?: unknown; note?: unknown };
        const version = typeof body.version === "string" && body.version.trim() ? body.version.trim() : undefined;
        if (version === undefined) return undefined;
        const packageName = typeof body.packageName === "string" && body.packageName.trim()
          ? body.packageName.trim()
          : undefined;
        const note = typeof body.note === "string" && body.note.trim() ? body.note.trim() : undefined;
        return {
          version,
          ...(packageName === undefined ? {} : { packageName }),
          ...(note === undefined ? {} : { note }),
        };
      } catch {
        return undefined;
      }
    },
  };
}

/** Extract the package name from an `npm install -g <pkg>[@version]` command. */
export function npmPackageName(command: string): string | undefined {
  const match = command.match(/npm\s+install\s+(?:-g|--global)\s+([^\s]+)/);
  const raw = match?.[1];
  if (raw === undefined) return undefined;
  // Strip a trailing `@version` for both scoped and unscoped packages.
  const at = raw.lastIndexOf("@");
  return at > 0 ? raw.slice(0, at) : raw;
}

/** Extract the package name from a `pipx install <pkg>[==version]` command. */
export function pipxPackageName(command: string): string | undefined {
  const match = command.match(/pipx\s+install\s+([^\s]+)/);
  const raw = match?.[1];
  if (raw === undefined) return undefined;
  // Strip a pip version specifier (`==0.16.0`).
  return raw.split("==")[0] ?? undefined;
}
