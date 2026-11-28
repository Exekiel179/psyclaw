#!/usr/bin/env python3
"""Before a Python package install: how big is it, which download route is fastest, how long will it take.

usage: python3 pkgnet.py [--python /path/to/target/python] [--json] PACKAGE [PACKAGE ...]

Looks up each package's wheel for the target interpreter on PyPI, then downloads the first
~1 MB of that file from PyPI and a few well-known mirrors (through the proxy in the
environment, and directly when a proxy is set). Prints size, speed per route, the estimated
time, and the install command for the fastest route. Downloads nothing beyond the probe
bytes and installs nothing. Standard library only.
"""
import argparse
import concurrent.futures
import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request

# Only these indexes are probed. Never add an index taken from a web page or a README.
INDEXES = [
    ("pypi", "https://pypi.org/simple", "https://files.pythonhosted.org/packages/"),
    ("tuna", "https://pypi.tuna.tsinghua.edu.cn/simple", "https://pypi.tuna.tsinghua.edu.cn/packages/"),
    ("aliyun", "https://mirrors.aliyun.com/pypi/simple", "https://mirrors.aliyun.com/pypi/packages/"),
    ("ustc", "https://mirrors.ustc.edu.cn/pypi/simple", "https://mirrors.ustc.edu.cn/pypi/packages/"),
]
PROBE_BYTES = 1_000_000
PROBE_SECONDS = 12
ASK_MB = 300         # at or above this size (disk space), ask the researcher first
ASK_MINUTES = 5      # or when the best route needs longer than this


def target_tags(python):
    """(cpXY, platform words) of the interpreter that will receive the install."""
    code = "import sys,sysconfig;print('cp%d%d'%sys.version_info[:2]);print(sysconfig.get_platform())"
    try:
        out = subprocess.run([python, "-c", code], capture_output=True, text=True, timeout=20).stdout.split()
        cp, plat = out[0], out[1].lower()
    except Exception:
        cp, plat = "cp%d%d" % sys.version_info[:2], sys.platform
    if plat.startswith("macosx") or plat == "darwin":
        arch = "arm64" if "arm64" in plat or os.uname().machine == "arm64" else "x86_64"
        words = ["macosx", arch]
    elif plat.startswith("win"):
        words = ["win_amd64"] if "amd64" in plat else ["win32"]
    else:
        arch = "aarch64" if "aarch64" in plat or "arm" in plat else "x86_64"
        words = ["linux", arch]
    return cp, words


def pick_file(files, cp, words):
    """The wheel pip/uv would most likely take for this interpreter; sdist as a fallback."""
    def fits_platform(name):
        if "none-any" in name:
            return True
        if "macosx" in words:
            return "macosx" in name and (words[1] in name or "universal2" in name)
        return all(w in name for w in words)

    wheels = [f for f in files if f["filename"].endswith(".whl") and fits_platform(f["filename"])]
    exact = [f for f in wheels if f"-{cp}-" in f["filename"]]
    abi3 = [f for f in wheels if "abi3" in f["filename"]]
    pure = [f for f in wheels if "none-any" in f["filename"]]
    for group in (exact, abi3, pure):
        if group:
            return group[0]
    sdists = [f for f in files if f["packagetype"] == "sdist"]
    return sdists[0] if sdists else None


def opener(direct):
    if direct:
        return urllib.request.build_opener(urllib.request.ProxyHandler({}))
    return urllib.request.build_opener()


def lookup(package, cp, words):
    with opener(False).open(f"https://pypi.org/pypi/{urllib.parse.quote(package)}/json", timeout=20) as r:
        data = json.load(r)
    f = pick_file(data.get("urls") or [], cp, words)
    return data["info"]["version"], f


def probe(url, direct):
    """Bytes per second for the first PROBE_BYTES of url, or None."""
    req = urllib.request.Request(url, headers={"Range": f"bytes=0-{PROBE_BYTES - 1}", "User-Agent": "pkgnet-probe"})
    start = time.time()
    got = 0
    try:
        with opener(direct).open(req, timeout=PROBE_SECONDS) as r:
            while got < PROBE_BYTES and time.time() - start < PROBE_SECONDS:
                chunk = r.read(65536)
                if not chunk:
                    break
                got += len(chunk)
    except Exception:
        return None
    elapsed = time.time() - start
    return got / elapsed if got >= 64 * 1024 and elapsed > 0 else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("packages", nargs="*")
    ap.add_argument("--python", default=sys.executable)
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    proxy = any(os.environ.get(k) for k in ("HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"))
    cp, words = target_tags(args.python)
    files = []
    for pkg in args.packages:
        try:
            version, f = lookup(pkg, cp, words)
        except Exception as e:
            files.append({"package": pkg, "error": f"PyPI lookup failed: {e}"})
            continue
        if not f:
            files.append({"package": pkg, "version": version, "error": "no file found"})
            continue
        files.append({"package": pkg, "version": version, "filename": f["filename"], "mb": f["size"] / 1e6, "url": f["url"]})

    sized = [f for f in files if "url" in f]
    total_mb = sum(f["mb"] for f in sized)
    routes = []
    probe_url = max(sized, key=lambda f: f["mb"])["url"] if sized else None
    if probe_url is None:
        # Package names unknown (e.g. -r requirements.txt): measure the routes on pip's own wheel.
        try:
            probe_url = lookup("pip", cp, words)[1]["url"]
        except Exception:
            probe_url = None
    if probe_url:
        path = probe_url.split("/packages/", 1)[1]
        jobs = []
        for name, index, base in INDEXES:
            for direct in ([False, True] if proxy else [False]):
                label = f"{name}{' (direct)' if direct else (' (proxy)' if proxy else '')}"
                jobs.append((label, name, index, base + path, direct))
        with concurrent.futures.ThreadPoolExecutor(len(jobs)) as pool:
            speeds = list(pool.map(lambda j: probe(j[3], j[4]), jobs))
        for (label, name, index, _url, direct), bps in zip(jobs, speeds):
            routes.append({"route": label, "index": index, "direct": direct, "kb_s": round(bps / 1024) if bps else None,
                           "minutes": round(total_mb * 1e6 / bps / 60, 1) if bps and total_mb else None})
    ok = sorted([r for r in routes if r["kb_s"]], key=lambda r: -r["kb_s"])
    best = ok[0] if ok else None
    ask = bool(best is None or total_mb >= ASK_MB or (best["minutes"] or 0) > ASK_MINUTES)

    pkgs = " ".join(args.packages)
    command = None
    if best:
        prefix = "env -u HTTPS_PROXY -u HTTP_PROXY -u https_proxy -u http_proxy -u ALL_PROXY -u all_proxy " if best["direct"] else ""
        index = "" if best["index"] == INDEXES[0][1] else f" --index-url {best['index']}"
        command = f"{prefix}uv pip install --python {args.python}{index} {pkgs}"
    result = {"target": {"python": args.python, "tag": cp, "platform": words}, "files": files, "total_mb": round(total_mb, 1),
              "routes": routes, "best": best, "ask_researcher_first": ask, "command": command}
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return
    print(f"target: {args.python} ({cp}, {' '.join(words)})")
    for f in files:
        print(f"  {f['package']}: " + (f"{f['version']} {f['filename']} {f['mb']:.1f} MB" if "mb" in f else f.get("error", "")))
    print(f"total (named packages only; dependencies come on top): {total_mb:.1f} MB")
    for r in routes:
        print(f"  {r['route']:<16} " + (f"{r['kb_s']:>6} KB/s  ~{r['minutes']} min" if r["kb_s"] else "  failed or too slow"))
    if best:
        print(f"fastest: {best['route']}  ~{best['minutes']} min")
        print(f"command: {command}")
    else:
        print("no route worked: report this to the researcher; do not start the install")
    print("ask the researcher first: " + ("YES" if ask else "no"))


if __name__ == "__main__":
    main()
