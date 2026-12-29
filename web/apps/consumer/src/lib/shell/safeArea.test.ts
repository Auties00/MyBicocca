import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** The declarations of a component's rule, by the selector as it is written. */
function rule(component: string, selector: string): string {
	const source = readFileSync(new URL(`../../${component}`, import.meta.url), 'utf8');
	const style = source
		.slice(source.indexOf('<style>') + '<style>'.length)
		.replaceAll(/\/\*[\s\S]*?\*\//g, '');
	const rules = [...style.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
	return rules
		.filter(([, selectors]) => selectors?.split(',').some((one) => one.trim() === selector))
		.map(([, , declarations]) => declarations)
		.join('');
}

/*
 * A phone on its side: the camera's housing stands over the page's edge, on the left or the right
 * (iPhone 17 Pro Max, iOS 26.5: over the X that leaves a quiz and the start of its questions).
 */
describe('beside the camera of a phone on its side', () => {
	it.each(['.tabs .column', '.immersive .column'])(
		'the shell without its side navigation keeps the page clear on the left: %s',
		(selector) => {
			expect(rule('lib/shell/AppShell.svelte', selector)).toContain(
				'padding-inline-start: var(--safe-left)'
			);
			expect(rule('lib/shell/AppShell.svelte', '.column')).toContain(
				'padding-inline-end: var(--safe-right)'
			);
		}
	);

	it.each([
		['lib/features/auth/components/OnboardingFlow.svelte', '.onboarding'],
		['lib/features/auth/components/MoodleRemoteBrowser.svelte', '.remote-browser'],
		['lib/features/settings/components/security/LockScreen.svelte', '.screen'],
		['routes/login/moodle-remote/+page.svelte', '.callback-page']
	])('a page outside the shell keeps clear on both sides: %s', (component, selector) => {
		const padding = /\bpadding: ([^;]*);/.exec(rule(component, selector))?.[1];
		expect(padding).toContain('var(--safe-left)');
		expect(padding).toContain('var(--safe-right)');
	});

	it.each([
		['lib/features/auth/components/MoodleRemoteBrowser.svelte', '.app-bar'],
		['lib/features/quiz/components/AttemptBar.svelte', '.bar'],
		['lib/features/quiz/components/AttemptDock.svelte', '.dock'],
		['lib/features/course/components/video/VideoPlayer.svelte', '.bar'],
		['lib/features/course/components/viewer/FileViewer.svelte', '.bar']
	])(
		'a full-screen page’s bar reaches both edges, what it holds stays clear: %s',
		(component, selector) => {
			const bar = rule(component, selector);
			expect(bar).toContain(
				'margin-inline: calc(-1 * var(--safe-left)) calc(-1 * var(--safe-right));'
			);
			const padding = /\bpadding: ([^;]*);/.exec(bar)?.[1];
			expect(padding).toContain('var(--safe-left)');
			expect(padding).toContain('var(--safe-right)');
		}
	);

	it.each([
		['lib/features/questionnaires/components/CompileBar.svelte', '.bar'],
		['lib/features/studyplan/components/WizardBar.svelte', '.bar'],
		['lib/features/mensa/components/MensaPage.svelte', '.mobile-cart-bar']
	])('a bar over the page stands clear on both sides: %s', (component, selector) => {
		const inset = /\binset(?:-inline)?: ([^;]*safe-left[^;]*);/.exec(
			rule(component, selector)
		)?.[1];
		expect(inset).toContain('var(--safe-left)');
		expect(inset).toContain('var(--safe-right)');
	});

	it('the floating button stands clear at its edge', () => {
		expect(rule('lib/ui/Fab.svelte', '.fab')).toContain(
			'inset-inline-end: calc(var(--gutter) + var(--safe-right));'
		);
	});

	it.each([
		['lib/features/calendar/components/AgendaSheet.svelte', '.sheet'],
		['routes/+error.svelte', '.page'],
		['routes/+layout.svelte', '.slow']
	])('what a sheet or a page without the shell holds stays clear: %s', (component, selector) => {
		const padding = /\bpadding(?:-inline)?: ([^;]*);/.exec(rule(component, selector))?.[1];
		expect(padding).toContain('var(--safe-left)');
		expect(padding).toContain('var(--safe-right)');
	});
});
