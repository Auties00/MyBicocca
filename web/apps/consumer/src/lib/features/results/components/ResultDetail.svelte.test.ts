import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UnclearWrite } from '#lib/data/unclear.ts';
import { m } from '#lib/paraglide/messages.js';
import { stubPage } from '#lib/testing/page.ts';

type Props = { open: boolean; title: string; onconfirm: () => Promise<void>; onclosed: () => void };
const dialogs = vi.hoisted(() => new Map<string, Props>());
const decide = vi.hoisted(() => vi.fn());
const view = vi.hoisted(() => ({ current: {} as object }));
vi.mock('$app/navigation', () => ({ goto: async () => {} }));
vi.mock('$app/state', () => ({ page: { state: {}, url: new URL('https://app.test/') } }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('#lib/ui/ConfirmDialog.svelte', () => ({
	default: (_: unknown, props: Props) => (dialogs.set(props.title, props), {})
}));
vi.mock('#lib/data/network.svelte.ts', () => ({
	network: { online: true },
	whenBack: () => () => undefined
}));
vi.mock('../studyPlan.svelte.ts', () => ({ studyPlanExamHref: () => () => '/plan' }));
vi.mock('../decide.ts', () => ({ decide, decisionFailure: () => '' }));
vi.mock('../results.svelte.ts', async () => {
	const { Doubts } = await import('#lib/data/doubts.svelte.ts');
	return { doubts: new Doubts(), useResultsView: () => view.current };
});
vi.mock('./ResultHero.svelte', () => ({ default: () => ({}) }));
vi.mock('./OutcomePanel.svelte', () => ({ default: () => ({}) }));

const result = {
	id: '7',
	applicationListId: 7,
	title: 'Reti',
	code: 'E1',
	callDescription: null,
	credits: null,
	takenOn: null,
	bookedOn: null,
	note: null,
	grade: { kind: 'numeric', value: 28, cumLaude: false },
	choice: null as string | null,
	pending: true,
	lapsed: false,
	deadline: new Date(2027, 0, 20),
	daysLeft: 3,
	booking: '1-2-3'
};
let page: Document;
let shown: object;
let read = $state.raw({ result, askedAt: 1 });
const refresh = vi.fn(async () => {});

beforeEach(async () => {
	const dom = stubPage();
	const query = { matches: false, addEventListener() {}, removeEventListener() {} };
	const screen = { width: 1280, height: 800, addEventListener() {} };
	Object.assign(dom, { screen, innerWidth: 1280, innerHeight: 800, matchMedia: () => query });
	page = dom.document as unknown as Document;
	dialogs.clear();
	read = { result, askedAt: 1 };
	refresh.mockReset().mockResolvedValue(undefined);
	decide.mockReset().mockRejectedValue(new UnclearWrite({ kind: 'timeout' }));
	view.current = {
		wide: false,
		results: {
			scope: { account: { id: 'a' }, career: { id: 1 } },
			closed: false,
			split: { pending: [], archived: [] },
			find: () => read.result,
			query: {
				get askedAt() {
					return read.askedAt;
				},
				data: [],
				status: 'success',
				refreshing: false,
				refresh
			}
		}
	};
	const { doubts } = await import('../results.svelte.ts');
	doubts.clear('a/1/7');
	const { default: ResultDetail } = await import('./ResultDetail.svelte');
	shown = mount(ResultDetail, { target: page.body, props: { id: '7' } });
	flushSync();
}, 60_000);
afterEach(async () => {
	await unmount(shown);
	vi.unstubAllGlobals();
});

const button = (words: string) =>
	[...page.querySelectorAll('button')].find(({ textContent }) => textContent.includes(words));
const later = () => Date.now() + 1_000;

async function lost() {
	button(m.results_accept())!.click();
	flushSync();
	const dialog = dialogs.get(m.results_accept_title())!;
	expect(dialog.open).toBe(true);
	await dialog.onconfirm();
	flushSync();
	expect(dialog.open).toBe(false);
	expect(page.body.textContent).toContain(m.results_unclear());
}

it('neither choice is offered again before the results were read since one got no answer', async () => {
	await lost();
	expect(button(m.results_accept())).toBeUndefined();
	expect(button(m.results_reject())).toBeUndefined();
	expect(button(m.results_check_again())).toBeDefined();

	read = { result, askedAt: later() };
	flushSync();
	expect(page.body.textContent).toContain(m.results_unconfirmed_body());
	expect(button(m.results_accept())).toBeDefined();
	expect(button(m.results_reject())).toBeDefined();
});

it('results on their way since before the answer was lost offer no choice', async () => {
	await lost();
	refresh.mockImplementation(async () => {
		read = { result, askedAt: Date.now() - 1_000 };
	});
	button(m.results_check_again())!.click();
	await new Promise((resolve) => setTimeout(resolve, 20));
	flushSync();
	expect(refresh).toHaveBeenCalledTimes(2);
	expect(button(m.results_accept())).toBeUndefined();
	expect(page.body.textContent).toContain(m.results_unclear());
});

it('says what Esse3 has of it, once read', async () => {
	await lost();
	read = { result: { ...result, choice: 'accepted', pending: false }, askedAt: later() };
	flushSync();
	expect(page.body.textContent).not.toContain(m.results_unclear());
	expect(button(m.results_accept())).toBeUndefined();
	expect(decide).toHaveBeenCalledOnce();
});
