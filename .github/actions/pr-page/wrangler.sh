#!/usr/bin/env bash
# Installs wrangler here, with every package below it as package-lock.json has it, and once more after a failure:
# it is given Cloudflare's token, so nothing published a minute ago may come with it. None of the packages needs its
# install script for what wrangler does here. To change the version: package.json, then
# `npm install --package-lock-only --before=<a day a few days ago>`.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
[ ! -x node_modules/.bin/wrangler ] || exit 0
install() { timeout 120 npm ci --ignore-scripts --no-audit --no-fund; }
install || { sleep 10; install; }
