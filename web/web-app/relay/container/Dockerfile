# syntax=docker/dockerfile:1

# Stage 1: Install the single runtime dependency (`ws`) and stage minimal TS sources
# on a Debian Trixie image matching `chromedp/headless-shell:stable` so the Node 24 binary
# can be copied cleanly without npm, npx, corepack, yarn, or C++ headers (~100 MB saved).
FROM node:24-trixie-slim AS builder

WORKDIR /app

COPY container/package.json ./container/package.json
RUN npm install --prefix ./container --omit=dev --no-audit --no-fund \
	&& printf '{"type":"module"}\n' > /app/package.json

COPY src/protocol.ts ./src/protocol.ts
COPY src/browser/cdp.ts ./src/browser/cdp.ts
COPY src/browser/domMirrorTransform.ts ./src/browser/domMirrorTransform.ts
COPY src/browser/md5.ts ./src/browser/md5.ts
COPY src/browser/protocol.ts ./src/browser/protocol.ts
COPY src/browser/phantomStreamCaptureBundle.ts ./src/browser/phantomStreamCaptureBundle.ts
COPY src/browser/sessionController.ts ./src/browser/sessionController.ts
COPY container/server.ts ./container/server.ts

# Stage 2: Minimal runtime built on `chromedp/headless-shell:stable` (stripped Chromium
# `headless_shell` compiled without GTK3/X11/Mesa/D-Bus/Cups/ALSA/Pango/Cairo and with
# standard `Chrome/*` UA), cutting the container image from ~1 GB (14 layers) to ~470 MB.
FROM chromedp/headless-shell:stable

ENV DEBIAN_FRONTEND=noninteractive \
	NODE_ENV=production \
	PORT=8080 \
	CHROME_PATH=/headless-shell/headless-shell \
	HOME=/tmp

# Install only CA certs, dumb-init (reaps zombie renderers & forwards SIGTERM), and
# fonts-liberation (metric-compatible core web fonts so DOM hit-testing aligns 1:1).
RUN apt-get update && apt-get install -y --no-install-recommends \
	ca-certificates \
	dumb-init \
	fonts-liberation \
	&& rm -rf /var/lib/apt/lists/* /var/cache/apt/* /usr/share/doc/* /usr/share/man/* /usr/share/info/* \
	&& useradd --system --uid 1000 --no-create-home --shell /usr/sbin/nologin app

WORKDIR /app

COPY --from=builder /usr/local/bin/node /usr/local/bin/node
COPY --from=builder --chown=app:app /app /app

USER app
EXPOSE 8080

# Build-time smoke check: verify all shared libraries resolve and headless-shell boots as `app`.
RUN set -e; \
	missing="$(ldd /usr/local/bin/node /headless-shell/headless-shell | grep 'not found' || true)"; \
	if [ -n "$missing" ]; then echo "Missing shared libraries:"; echo "$missing"; exit 1; fi; \
	node -v; \
	node --input-type=module -e ' \
		import { spawn } from "node:child_process"; \
		import { mkdtempSync, rmSync } from "node:fs"; \
		const dir = mkdtempSync("/tmp/mb-check-"); \
		const cleanup = () => rmSync(dir, { recursive: true, force: true }); \
		const p = spawn("/headless-shell/headless-shell", [ \
			"--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", \
			"--disable-gpu", "--disable-software-rasterizer", "--no-first-run", \
			"--no-default-browser-check", "--disable-background-networking", \
			"--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0", \
			"--user-data-dir=" + dir, "about:blank" \
		], { stdio: ["ignore", "ignore", "pipe"] }); \
		let buf = ""; \
		let verified = false; \
		const timer = setTimeout(() => { p.kill("SIGKILL"); cleanup(); console.error("Timeout:", buf); process.exit(1); }, 10000); \
		p.stderr.on("data", (c) => { \
			buf += c.toString(); \
			const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(buf); \
			if (m && !verified) { \
				verified = true; \
				clearTimeout(timer); \
				console.log("Verified headless-shell:", m[1]); \
				p.kill("SIGTERM"); \
				setTimeout(() => p.kill("SIGKILL"), 2000).unref(); \
			} \
		}); \
		p.on("exit", (code) => { \
			clearTimeout(timer); \
			cleanup(); \
			if (verified) process.exit(0); \
			console.error("headless-shell exited prematurely:", code, buf); \
			process.exit(1); \
		}); \
	'

ENTRYPOINT ["/usr/bin/dumb-init", "--"]
CMD ["node", "container/server.ts"]
