// The page's icons, made from the app's own one (web/apps/consumer/static/favicon.svg), never a copy of
// it: the mark of the top bar as it is, and the tab's icon for each state with a dot on it, large
// enough to tell at 16 px. Run where the page is written: publish (write.ts, upload.ts) and the pull
// request page's action (.github/actions/pr-page).
//
//   node icons.mjs <favicon.svg> <out folder>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The app's icon, from this folder (src/publish/page) up to the repository. */
export const FAVICON = fileURLToPath(new URL('../../../../apps/consumer/static/favicon.svg', import.meta.url));

const DOTS = { passed: '#1a7f37', failed: '#c62828', running: '#d08700' };

/** The page's icon files by name: icon.svg, and icon-<state>.svg with a dot in the lower right. */
export function icons(favicon) {
	const svg = String(favicon).trim();
	const box = /viewBox="\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)\s*"/.exec(svg);
	if (!svg.startsWith('<svg') || !svg.endsWith('</svg>') || !box) throw Error('Not the SVG of an icon with a viewBox');
	const [x, y, w, h] = box.slice(1).map(Number);
	const r = Math.min(w, h) * 0.22;
	const dot = (fill) => `<circle cx="${x + w - r}" cy="${y + h - r}" r="${r}" fill="${fill}" stroke="#fff" stroke-width="${r * 0.3}"/>`;
	return {
		'icon.svg': svg,
		...Object.fromEntries(Object.entries(DOTS).map(([state, fill]) => [`icon-${state}.svg`, `${svg.slice(0, -'</svg>'.length)}${dot(fill)}</svg>`]))
	};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [favicon, out] = process.argv.slice(2);
	mkdirSync(out, { recursive: true });
	for (const [name, svg] of Object.entries(icons(readFileSync(favicon, 'utf8')))) writeFileSync(join(out, name), svg);
}
