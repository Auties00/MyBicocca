import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';

type Navigation = { type: string; from: { url: URL }; to: { url: URL } };
type Told = (navigation: Navigation) => unknown;
const kit = vi.hoisted(() => ({ told: [] as unknown[] }));
vi.mock('$app/navigation', () => ({ onNavigate: (callback: Told) => kit.told.push(callback) }));

const { onPageLeft } = await import('./pageLeft.ts');
const { shell } = await import('./shell.svelte.ts');

const navigate = (type: string, from: string, to: string) =>
	Promise.all(
		(kit.told as Told[]).map((told) =>
			told({
				type,
				from: { url: new URL(from, 'https://app.test') },
				to: { url: new URL(to, 'https://app.test') }
			})
		)
	);

beforeEach(() => {
	kit.told = [];
	onPageLeft(() => shell.closeLayers());
	shell.accountOpen = shell.paletteOpen = shell.shortcutsOpen = true;
});

const open = () => [shell.accountOpen, shell.paletteOpen, shell.shortcutsOpen];

it.each([
	['Back', 'popstate'],
	['a message’s button', 'goto']
])(
	'the account menu, the search and the list of shortcuts close as another page shows: %s',
	async (_, type) => {
		await navigate(type, '/services/fees', '/services');
		expect(open()).toEqual([false, false, false]);
	}
);

it('they stay as the same page changes: the press that opens a menu closes an event of the calendar', async () => {
	await navigate('popstate', '/calendar?event=4', '/calendar');
	expect(open()).toEqual([true, true, true]);
});

it('they stay as the page of a link comes, pressed before they opened', async () => {
	await navigate('link', '/calendar', '/services');
	expect(open()).toEqual([true, true, true]);
});

it.each([
	['AppShell', 'onPageLeft(() => shell.closeLayers());'],
	['AccountMenu', 'onPageLeft(() => (signOutOpen &&= signingOut));']
])('%s asks for it', (component, call) => {
	const source = readFileSync(new URL(`./${component}.svelte`, import.meta.url), 'utf8');
	expect(source).toContain(call);
});
