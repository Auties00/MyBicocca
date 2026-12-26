import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MoodleQuizQuestion } from '@mybicocca/data-api/elearning';
import { DataFailure } from '#lib/data/errors.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';

type Navigation = {
	type: string;
	delta?: number;
	to: { url: URL } | null;
	cancel: () => void;
};

/** The tab: what the page asked to be told of navigations, and where it was led. */
const tab = vi.hoisted(() => ({
	leaving: undefined as ((navigation: Navigation) => void) | undefined,
	went: [] as (string | number)[]
}));
vi.mock('$app/navigation', () => ({
	beforeNavigate: (callback: (navigation: Navigation) => void) => (tab.leaving = callback),
	goto: async (href: string) => void tab.went.push(href)
}));
vi.mock('./queries.ts', () => ({ invalidateAttempts: () => undefined }));
vi.stubGlobal('history', { go: (delta: number) => tab.went.push(delta) });

const { AttemptSession } = await import('./attempt.svelte.ts');
const { LeaveGuard } = await import('./navigation.svelte.ts');

const ATTEMPT = '/elearning/5/quiz/7/attempt/1';
const unavailable = new DataFailure({ kind: 'unavailable', service: 'moodle', status: 503 });

/** A guard over an attempt with an answer not saved yet; `down`: E-Learning takes none. */
function guarded(down = false) {
	const state = { active: true, dirty: true, down, behind: 0, saves: 0 };
	const guard = new LeaveGuard({
		active: () => state.active,
		dirty: () => state.dirty,
		flush: async () => {
			state.saves++;
			if (state.down) throw unavailable;
			if (state.behind-- <= 0) state.dirty = false;
		},
		inside: (url) => url.pathname === ATTEMPT
	});
	return { state, guard };
}

/** A guard over a real attempt with one answer not saved; `onsave` runs during each of its saves. */
async function running(onsave: (data: { name: string; value: string }[]) => void) {
	const saved: unknown[] = [];
	const question = {
		slot: 1,
		type: 'shortanswer',
		page: 0,
		html: '<div class="formulation"><input type="text" name="q9:1_answer" value=""></div>',
		sequenceCheck: 1,
		flagged: false,
		state: 'todo',
		mark: null,
		maxMark: 1
	} as MoodleQuizQuestion;
	const quiz = {
		getAttemptData: async () => ({ nextPage: -1, questions: [question] }),
		saveAttempt: async (_id: number, data: { name: string; value: string }[]) => {
			saved.push(data);
			onsave(data);
			return { status: true, warnings: [] };
		}
	};
	const api = {
		moodle: <T>(call: (moodle: unknown, auth: unknown) => Promise<T>) => call({ quiz }, {})
	};
	const attempt = new AttemptSession({
		scope: () => ({ api }) as unknown as SessionScope,
		courseId: 5,
		quizId: 7,
		attemptId: 1,
		autoSavePeriod: () => 0,
		deadline: () => null
	});
	await attempt.load(0);
	attempt.answer(1, 'q9:1_answer', 'first');
	const guard = new LeaveGuard({
		active: () => true,
		dirty: () => attempt.dirty,
		flush: () => attempt.flush(),
		inside: () => false
	});
	return { attempt, guard, saved };
}

/** A navigation away; whether the guard stopped it. */
function navigate(type: string, path: string | null, delta?: number): boolean {
	const cancel = vi.fn();
	const to = path === null ? null : { url: new URL(path, 'https://app.example') };
	tab.leaving?.({ type, delta, to, cancel });
	return cancel.mock.calls.length > 0;
}

describe('LeaveGuard', () => {
	beforeEach(() => void tab.went.splice(0));

	it('saves and lets through a move between the pages of the attempt', () => {
		const { state, guard } = guarded();
		expect(navigate('goto', `${ATTEMPT}?page=2`)).toBe(false);
		expect(state.saves).toBe(1);
		expect(guard.open).toBe(false);
	});

	it('asks before Back or a link leads out, and goes there once the answers are saved', async () => {
		for (const [type, delta, went] of [
			['popstate', -2, -2],
			['link', undefined, '/home?tab=1']
		] as const) {
			tab.went.splice(0);
			const { state, guard } = guarded();
			expect(navigate(type, '/home?tab=1', delta)).toBe(true);
			expect(guard.open).toBe(true);
			expect(tab.went).toEqual([]);
			await guard.leave(false);
			expect(state.dirty).toBe(false);
			expect(tab.went).toEqual([went]);
			expect(navigate('link', '/home')).toBe(false);
		}
	});

	it('stays when the answers it said were saved cannot be, and goes once the student knows', async () => {
		const { guard } = guarded(true);
		navigate('popstate', '/home', -1);
		await expect(guard.leave(false)).rejects.toBe(unavailable);
		expect(tab.went).toEqual([]);
		expect(navigate('popstate', '/home', -1)).toBe(true);
		await guard.leave(true);
		expect(tab.went).toEqual([-1]);
	});

	it('saves again what a save before the last one failed to', async () => {
		const { state, guard } = guarded();
		state.behind = 1;
		navigate('link', '/home');
		await guard.leave(false);
		expect(state.saves).toBe(2);
		expect(state.dirty).toBe(false);
		expect(tab.went).toEqual(['/home']);
	});

	it('gives up saving after three rounds that end well and leave answers unsaved', async () => {
		const { state, guard } = guarded();
		state.behind = Infinity;
		navigate('link', '/home');
		await expect(guard.leave(false)).rejects.toThrow('still not saved');
		expect(state.saves).toBe(3);
		expect(guard.refused).toBe(true);
		expect(tab.went).toEqual([]);
		await guard.leave(true);
		expect(state.saves).toBe(6);
		expect(tab.went).toEqual(['/home']);
	});

	it('ends for a student who answers on during every save', async () => {
		const { attempt, guard, saved } = await running(() => attempt.answer(1, 'q9:1_answer', 'more'));
		navigate('link', '/home');
		await expect(guard.leave(false)).rejects.toThrow('still not saved');
		expect(saved).toHaveLength(3);
		expect(attempt.dirty).toBe(true);
		expect(tab.went).toEqual([]);
		attempt.dispose();
	});

	it('leaves after one save when E-Learning keeps something else than it was sent', async () => {
		const { attempt, guard, saved } = await running((data) => (data[0].value = 'changed'));
		navigate('link', '/home');
		await guard.leave(false);
		expect(saved).toHaveLength(1);
		expect(attempt.dirty).toBe(false);
		expect(tab.went).toEqual(['/home']);
	});

	it('stays for the page to say why when the refused save ended the attempt', async () => {
		const { state, guard } = guarded(true);
		navigate('link', '/home');
		state.active = false;
		await guard.leave(false);
		expect(tab.went).toEqual([]);
	});

	it('asks before a way out the page itself offers', async () => {
		const { guard } = guarded(true);
		const back = vi.fn();
		guard.ask(back);
		expect(guard.open).toBe(true);
		expect(back).not.toHaveBeenCalled();
		await guard.leave(true);
		expect(back).toHaveBeenCalledTimes(1);
	});

	it('has the browser ask before the tab closes with answers not saved', () => {
		const { state } = guarded();
		expect(navigate('leave', null)).toBe(true);
		state.dirty = false;
		expect(navigate('leave', null)).toBe(false);
	});
});
