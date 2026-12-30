import { parseHTML } from 'linkedom';
import { flushSync, mount, unmount } from 'svelte';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { MoodleQuiz, MoodleQuizAttempt } from '@mybicocca/data-api/elearning';
import { m } from '#lib/paraglide/messages.js';

/** What the page draws, by the name of its parts, and what it says in passing. */
const drawn = vi.hoisted(() => ({
	parts: {} as Record<string, Record<string, (...args: unknown[]) => unknown> & { open: boolean }>,
	said: [] as string[],
	start: undefined as undefined | (() => Promise<unknown>)
}));
const part = vi.hoisted(() => (name: string) => ({
	default: (_: unknown, props: (typeof drawn.parts)[string]) => ((drawn.parts[name] = props), {})
}));

vi.mock('$app/navigation', () => ({ goto: () => Promise.resolve() }));
vi.mock('#lib/data/session.svelte.ts', () => ({
	session: {
		current: { account: { id: 'account' }, api: { moodle: () => drawn.start!() } }
	}
}));
vi.mock('#lib/ui/toast.svelte.ts', () => ({
	toast: { show: ({ message }: { message: string }) => drawn.said.push(message) }
}));
vi.mock('#lib/ui/Banner.svelte', () => part('Banner'));
vi.mock('#lib/ui/Button.svelte', () => part('Button'));
vi.mock('#lib/ui/ConfirmDialog.svelte', () => part('ConfirmDialog'));

const NOW = 1_800_000_000;
let dom: ReturnType<typeof parseHTML>;
let component: object | undefined;

beforeAll(async () => {
	vi.useFakeTimers({
		toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']
	});
	dom = parseHTML('<!doctype html><html><head></head><body></body></html>');
	/** Svelte reads the getters of these off the prototype, where linkedom has none. */
	class PageNode {
		static [Symbol.hasInstance](value: unknown) {
			return value instanceof (dom.Node as unknown as new () => object);
		}
		get firstChild(): unknown {
			return this.firstChild;
		}
		get nextSibling(): unknown {
			return this.nextSibling;
		}
	}
	const globals = {
		window: dom,
		document: dom.document,
		Node: PageNode,
		Element: dom.Element,
		HTMLElement: dom.HTMLElement,
		HTMLMediaElement: class {},
		Text: dom.Text,
		Comment: dom.Comment,
		customElements: { get: () => undefined }
	};
	for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
	await import('./QuizAction.svelte');
}, 60_000);

afterEach(async () => {
	if (component) await unmount(component);
	component = undefined;
});
afterAll(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

/** The quiz's page with the window open that asks before an attempt begins. */
async function asked(overrides: Partial<MoodleQuiz>) {
	const { default: QuizAction } = await import('./QuizAction.svelte');
	drawn.parts = {};
	drawn.said = [];
	vi.setSystemTime(NOW * 1000);
	component = mount(QuizAction, {
		target: dom.document.body as unknown as HTMLElement,
		props: {
			quiz: {
				id: 7,
				courseModule: 100,
				course: 5,
				timeOpen: 0,
				timeClose: 0,
				timeLimit: 0,
				attempts: 0,
				hasQuestions: 1,
				overdueHandling: 'autosubmit',
				...overrides
			} as MoodleQuiz,
			attempts: [] as MoodleQuizAttempt[],
			access: undefined,
			attemptAccess: undefined,
			courseId: 5,
			online: true,
			now: new Date(NOW * 1000)
		}
	});
	flushSync();
	drawn.parts.Button.onclick();
	flushSync();
	expect(drawn.parts.ConfirmDialog.open).toBe(true);
}
async function pass(seconds: number) {
	await vi.advanceTimersByTimeAsync(seconds * 1000);
	flushSync();
}
const promised = () => drawn.parts.ConfirmDialog.message;
const timed = (time: string) => m.quiz_start_message_timed({ time });

it.each([
	['closes sooner', { timeLimit: 1800, timeClose: NOW + 600 }, timed('10 minuti')],
	['closes later', { timeLimit: 5400, timeClose: NOW + 9000 }, timed('90 minuti')],
	['never closes', { timeLimit: 1800 }, timed('30 minuti')],
	['has a minute left', { timeLimit: 1800, timeClose: NOW + 119 }, timed('1 minuto')],
	['has less than one', { timeLimit: 1800, timeClose: NOW + 45 }, timed('45 secondi')],
	['has no time, and closes soon', { timeClose: NOW + 1200 }, timed('20 minuti')],
	['has no time, and closes another day', { timeClose: NOW + 90_000 }, m.quiz_start_message()]
])('says how long the attempt lasts in a quiz that %s', async (_, overrides, expected) => {
	await asked(overrides);
	expect(promised()).toBe(expected);
});

it('counts down while the window stays open, and closes it as the quiz closes', async () => {
	await asked({ timeLimit: 1800, timeClose: NOW + 125 });
	expect(promised()).toBe(timed('2 minuti'));
	await pass(10);
	expect(promised()).toBe(timed('1 minuto'));
	await pass(75);
	expect(promised()).toBe(timed('40 secondi'));
	await pass(39);
	expect(drawn.parts.ConfirmDialog.open).toBe(true);
	await pass(3);
	expect(drawn.parts.ConfirmDialog.open).toBe(false);
	expect(drawn.said).toEqual([m.quiz_blocked_closed()]);
});

it('lets a start on its way finish as the quiz closes', async () => {
	let answer: (value: unknown) => void = () => undefined;
	drawn.start = () => new Promise((resolve) => (answer = resolve));
	await asked({ timeLimit: 1800, timeClose: NOW + 5 });
	const begun = drawn.parts.ConfirmDialog.onconfirm() as Promise<void>;
	await pass(10);
	expect(drawn.parts.ConfirmDialog.open).toBe(true);
	expect(drawn.said).toEqual([]);
	answer({ attempt: { id: 71, currentPage: 0 } });
	await begun;
	await pass(2);
	expect(drawn.said).toEqual([]);
});

it('says that the quiz has closed once a start on its way fails', async () => {
	let fail: (reason: unknown) => void = () => undefined;
	drawn.start = () => new Promise((_, reject) => (fail = reject));
	await asked({ timeLimit: 1800, timeClose: NOW + 5 });
	const begun = (drawn.parts.ConfirmDialog.onconfirm() as Promise<void>).catch(() => 'failed');
	await pass(10);
	fail(new Error('closed'));
	expect(await begun).toBe('failed');
	await pass(1);
	expect(drawn.parts.ConfirmDialog.open).toBe(false);
	expect(drawn.said).toEqual([m.quiz_blocked_closed()]);
});
