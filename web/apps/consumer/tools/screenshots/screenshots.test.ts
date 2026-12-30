import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { PICTURES_PER_PART, partOf, partsFor, readCatalogue } from './catalogue.ts';
import { filesOf, LAYOUT_ON_DEMAND, pages, REPO, routeFolders } from './changed.ts';

const SHOTS = readCatalogue().shots;
const APP = 'web/apps/consumer';
const PLATFORMS = {
	Web: { folder: `${APP}/tools/screenshots`, shots: SHOTS.map((shot) => shot.name) },
	Android: {
		folder: 'android/tools/screenshots',
		shots: (
			JSON.parse(
				readFileSync(
					resolve(REPO, 'android/apps/consumer/src/demo/assets/screenshots.json'),
					'utf8'
				)
			) as { shots: { name: string }[] }
		).shots.map((shot) => shot.name)
	}
};

const shot = (name: string) => {
	const found = SHOTS.find((one) => one.name === `Screenshot_${name}`);
	if (!found) throw new Error(`No shot ${name}`);
	return found;
};

test('every page has a picture or a reason for none', () => {
	const pictured = SHOTS.map((one) => routeFolders(one.route)?.at(-1));
	const exempt = readCatalogue().exempt.flatMap(({ routes }) => routes);
	expect(
		pages()
			.filter((folder) => !pictured.includes(folder))
			.map((folder) => folder.slice(`${APP}/src/routes/`.length))
			.sort()
	).toEqual([...exempt].sort());
});

test.each(SHOTS)('$name shows a page of the app', (one) => {
	expect(routeFolders(one.route)).toBeDefined();
});

test.each(SHOTS.flatMap((one) => one.steps ?? []).filter((step) => step.message !== undefined))(
	'$message is a message',
	({ message }) => {
		const texts = JSON.stringify(
			readdirSync(resolve(REPO, APP, 'messages/en')).map((file) =>
				JSON.parse(readFileSync(resolve(REPO, APP, 'messages/en', file), 'utf8'))
			)
		);
		expect(texts).toContain(`"${message}":`);
	}
);

test('every picture the README shows exists', () => {
	const shown = [
		...readFileSync(resolve(REPO, 'README.md'), 'utf8').matchAll(/(?:src|href)="([^":]+)"/g)
	].map(([, path]) => path);
	expect(shown.length).toBeGreaterThan(300);
	expect(shown.filter((path) => !existsSync(resolve(REPO, path)))).toEqual([]);
});

test.each(Object.entries(PLATFORMS))('%s: every picture is of a shot', (_, { folder, shots }) => {
	const pictures = readdirSync(resolve(REPO, folder), { recursive: true, encoding: 'utf8' })
		.filter((file) => file.endsWith('.png'))
		.map((file) => file.replaceAll('\\', '/'));
	expect(pictures.length).toBeGreaterThan(0);
	expect(pictures.filter((file) => !shots.includes(file.replace(/^.*\/|\.png$/g, '')))).toEqual([]);
});

test('a screen is made of what its page and its layouts use', () => {
	const map = filesOf(shot('Map'));
	const fees = filesOf(shot('Fees'));
	expect(map).toContain('virtual:map-assets');
	expect(map).toContain(`${APP}/src/lib/features/map/components/MapCanvas.svelte`);
	expect(fees).not.toContain(`${APP}/src/lib/features/map/components/MapCanvas.svelte`);
	for (const screen of [map, fees]) {
		expect(screen).toContain(`${APP}/src/lib/shell/AppShell.svelte`);
		expect(screen).toContain('web/packages/styles/src/tokens.css');
		expect(screen).not.toContain(`${APP}/src/lib/shell/AccountMenu.svelte`);
	}
	expect(filesOf(shot('AccountSwitcher'))).toContain(`${APP}/src/lib/shell/AccountMenu.svelte`);
});

test.each(LAYOUT_ON_DEMAND)('%s exists', (path) => {
	expect(existsSync(resolve(REPO, path))).toBe(true);
});

test.each([1, PICTURES_PER_PART, PICTURES_PER_PART + 1, 612])(
	'the parts of %i pictures hold each once',
	(count) => {
		const pictures = Array.from({ length: count }, (_, index) => index);
		const parts = partsFor(count).map((part) => partOf(pictures, part));
		expect(parts.flat()).toEqual(pictures);
		expect(Math.max(...parts.map((part) => part.length))).toBeLessThanOrEqual(PICTURES_PER_PART);
	}
);

test('no pictures need no part, and a part must be one of them', () => {
	expect(partsFor(0)).toEqual([]);
	for (const part of ['0/2', '3/2', '1', 'x/2']) expect(() => partOf([1], part)).toThrow(part);
});
