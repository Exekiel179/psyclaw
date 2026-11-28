---
name: package-install
description: Installing Python, R or conda packages without stalling — check size and download speed first, switch to a faster mirror for that one command, ask the researcher before large or slow installs, and never sleep-poll a download.
license: MIT
---

# Package install

Use this before any `pip install`, `uv pip install`, `uv add`, `conda/mamba install`, `install.packages()` or `BiocManager::install()`, and whenever an install is slow, timed out or failed on the network.

## 1. Do you need it?

- An optional extra (a nicer 3D render, a faster backend) is not worth a long install. If the analysis already has a working fallback, keep the fallback and mention the extra in the summary.
- Check first whether the package is already importable in the interpreter the analysis uses.

## 2. pip and uv: PsyClaw picks the route

For `pip install`, `python -m pip install` and `uv pip install`, PsyClaw measures PyPI and the mirrors (tuna, aliyun, ustc; via the proxy and direct) before the command runs, and runs it through the fastest one for that command only. The tool result says which route was used. When the install would take more than 5 minutes (or is 300 MB or more), PsyClaw asks the researcher itself. You do not need to add `-i` or a mirror yourself; if you do, PsyClaw leaves the command alone.

An install expected to take a minute or more runs in the background: the shell call returns at once and PsyClaw sends a message when it finishes. Meanwhile do the work that does not need those packages; do not import them, re-run the install or wait with `sleep`.

If the result says the researcher skipped the install or will install it later, do not try again: continue with the fallback and note it in the summary.

To check sizes or speeds by hand: `python3 <this skill's directory>/pkgnet.py --python /path/to/target/python pkg1 pkg2`.

## 3. Running the install

- Run it in the foreground. For pip and uv PsyClaw sets the time limit from the measured speed.
- Do **not** start it in the background and check with `sleep` loops. Each check is a model request that costs money and adds nothing.
- Do **not** kill a download that is making progress: uv and pip do not resume partial downloads, so a restart begins from zero. If it timed out, tell the researcher instead of re-running it unchanged.
- After it finishes, import the package once to confirm, then continue.

## 4. R and conda

- R: test the speed first, then use a mirror for that call only:

  ```bash
  curl -s -o /dev/null -r 0-999999 -w '%{speed_download}\n' --max-time 12 https://cloud.r-project.org/src/base/R-4/R-4.4.0.tar.gz
  curl -s -o /dev/null -r 0-999999 -w '%{speed_download}\n' --max-time 12 https://mirrors.tuna.tsinghua.edu.cn/CRAN/src/base/R-4/R-4.4.0.tar.gz
  ```

  then `install.packages("pkg", repos = "https://mirrors.tuna.tsinghua.edu.cn/CRAN/")` when the mirror is faster.
- conda: `conda install -c https://mirrors.tuna.tsinghua.edu.cn/anaconda/cloud/conda-forge pkg` for that command only.
- Ask the researcher first when the install would take more than 5 minutes.
