# MyBicocca for the web

NPM workspace housing the consumer and admin web applications alongside their shared packages:

- [`apps/consumer/`](apps/consumer): the SvelteKit web app for students (and future professor workflows).
- [`apps/admin/`](apps/admin): the SvelteKit operations & metrics console, with the web Lab (floor plans, beacons and checkpoints for the indoor navigation) under `/lab`. `vite dev` also serves `/previews`, one preview per component.
- [`packages/data-api/`](packages/data-api): generated TypeScript SDK (`@mybicocca/data-api`).
- [`packages/lab-server/`](packages/lab-server/PROTOCOL.md): Cloudflare Worker keeping the indoor navigation data (`@mybicocca/lab-server`).
- [`packages/relay/`](packages/relay): Cloudflare Worker relay & Vite dev proxy (`@mybicocca/relay`).
- [`packages/telemetry/`](packages/telemetry): generated telemetry catalog (`@mybicocca/telemetry`).
- [`packages/styles/`](packages/styles): shared Bicocca design tokens and base CSS (`@mybicocca/styles`).
- [`landing-page/`](landing-page): the standalone marketing website.
