import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/state', () => ({ page: { state: {}, url: new URL('https://app.test/') } }));
vi.mock('#lib/data/careerInView.svelte.ts', () => ({ careerInView: {} }));
vi.mock('#lib/data/session.svelte.ts', () => ({ session: {} }));
vi.mock('#lib/shell/shell.svelte.ts', () => ({ shell: { sidebarCollapsed: false } }));

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

/** Whether the course at `path` opens beside the libretto, in a window `width` px wide. */
async function beside(path: string, width: number, containerQueries = true): Promise<boolean> {
	vi.stubGlobal('window', {
		screen: { width, height: 800 },
		innerWidth: width,
		innerHeight: 800,
		matchMedia: (query: string) => ({
			get matches() {
				if (query === 'print') return false;
				const wide = width >= Number(/(\d+)px/.exec(query)![1]);
				return query.startsWith('not all') ? !wide : wide;
			},
			addEventListener: () => {},
			removeEventListener: () => {}
		})
	});
	vi.stubGlobal('CSS', {
		supports: (feature: string) => containerQueries || !feature.includes('container-type')
	});
	const { opensBesideLibretto } = await import('./pane.svelte.ts');
	return opensBesideLibretto(new URL(path, 'https://app.test'));
}

it('opens a course of the libretto beside it where both fit', async () => {
	expect(await beside('/profile/exams/25001', 1440)).toBe(true);
}, 60_000);

it('leaves it a page of its own in a narrower window, or where the panes never split', async () => {
	expect(await beside('/profile/exams/25001', 1279)).toBe(false);
	vi.resetModules();
	expect(await beside('/profile/exams/25001', 1440, false)).toBe(false);
}, 60_000);

it('leaves a course of the study plan in the study plan', async () => {
	expect(await beside('/services/study-plan/25001', 1440)).toBe(false);
}, 60_000);
