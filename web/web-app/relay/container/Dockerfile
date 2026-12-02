# syntax=docker/dockerfile:1
FROM --platform=linux/amd64 node:24-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
	NODE_ENV=production \
	PORT=8080 \
	CHROME_PATH=/usr/bin/chromium \
	HOME=/tmp

# Install headless Chromium, core web fonts for accurate UniMiB/SPID/CIE layout metrics,
# CA certificates, and dumb-init (reaps zombie renderer processes and forwards SIGTERM).
RUN apt-get update && apt-get install -y --no-install-recommends \
	ca-certificates \
	chromium \
	dumb-init \
	fonts-dejavu-core \
	fonts-liberation \
	fonts-noto-core \
	&& rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install the single runtime dependency (`ws`) inside /app/container.
COPY container/package.json ./container/package.json
RUN npm install --prefix ./container --omit=dev --no-audit --no-fund

# Copy minimal TypeScript modules (executed natively by Node 24 type stripping).
COPY src/protocol.ts ./src/protocol.ts
COPY src/browser/cdp.ts ./src/browser/cdp.ts
COPY src/browser/domMirrorTransform.ts ./src/browser/domMirrorTransform.ts
COPY src/browser/md5.ts ./src/browser/md5.ts
COPY src/browser/protocol.ts ./src/browser/protocol.ts
COPY src/browser/rrwebRecordBundle.ts ./src/browser/rrwebRecordBundle.ts
COPY src/browser/sessionController.ts ./src/browser/sessionController.ts
COPY container/server.ts ./container/server.ts

RUN printf '{"type":"module"}\n' > /app/package.json \
	&& chown -R node:node /app

USER node
EXPOSE 8080

ENTRYPOINT ["/usr/bin/dumb-init", "--"]
CMD ["node", "container/server.ts"]
