<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { goto, snapshot } from '$app/navigation';
	import { page } from '$app/state';
	import IconBooksDuotone from '~icons/ph/books-duotone';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { rememberTabState } from '#lib/shell/tabMemory.svelte.ts';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import { reducedMotion } from '#lib/ui/media.ts';
	import { isTypingTarget } from '#lib/ui/platform.ts';
	import { registerShortcuts } from '#lib/ui/shortcuts.svelte.ts';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { completionSummary, goOnWith, landingIn, type OutlineSection } from '../../content.ts';
	import { getCourse } from '../../course.svelte.ts';
	import { FileOpener, setFileOpener } from '../../file/opener.svelte.ts';
	import { sectionPath } from '../../links.ts';
	import { continueWatching } from '../../video/progress.ts';
	import FileDialogs from '../FileDialogs.svelte';
	import { setOpenFolders } from './openFolders.ts';
	import SectionCard from './SectionCard.svelte';
	import SectionList from './SectionList.svelte';

	const course = getCourse();
	setFileOpener(new FileOpener(() => session.current));

	const contents = $derived(course.contents);
	const outline = $derived(course.outline ?? []);
	const progress = $derived(course.progress.data ?? {});
	const lastSeen = $derived(continueWatching(progress, course.id)?.cmId);
	const watched = (cmId: number) => progress[cmId]?.completed === true;
	const done = $derived(
		new Set(
			outline
				.filter((card) => {
					const { done, tracked } = completionSummary([card], watched);
					return tracked > 0 && done === tracked;
				})
				.map((card) => card.section.id)
		)
	);

	/*
	 * With room for both the sections are a list, and beside it stands the chosen one; else each opens
	 * where it is. Measured here: Safari 15 and Chrome 91 know no container queries.
	 */
	let width = $state(0);
	const beside = $derived(width >= 860);

	let now = $state(new Date());
	const expanded = new SvelteSet<number>();
	const folders = setOpenFolders(new SvelteSet<number>());

	/** What the address names: a section, or an activity in one. */
	const landing = $derived(landingIn(outline, page.url));

	/* The section to go on with, kept as it was found: what is watched meanwhile doesn't change the page. */
	let start = $state<number>();
	$effect.pre(() => {
		if (start !== undefined || outline.length === 0) return;
		if (course.progress.data === undefined && course.progress.status === 'pending') return;
		start = untrack(() => goOnWith(outline, lastSeen, done)?.section.id);
	});
	const chosen = $derived(landing?.card.section.id ?? start);

	const place = () => page.url.search + page.url.hash;
	/** The address already gone to: coming back to the page doesn't go there once more. */
	let landed = '';
	let restored: string | undefined;

	const capture = () => ({ sections: [...expanded], folders: [...folders] });
	const restore = (state: ReturnType<typeof capture>) => {
		expanded.clear();
		for (const id of state.sections) expanded.add(id);
		folders.clear();
		for (const id of state.folders) folders.add(id);
	};
	snapshot({ capture, restore });
	rememberTabState('course-content', capture, (state) => {
		// A remembered address can still name a lesson the reader scrolled past.
		restored = landed = place();
		restore(state);
	});

	const gate = new LoadingGate(() => contents.data === undefined && contents.status === 'pending');
	const updatedAt = $derived(contents.updatedAt ? new Date(contents.updatedAt) : undefined);

	/**
	 * Sections past the first few render once near the screen. The first ones never wait: they show
	 * on arrival, and if they were measured late they would grow in sight and push the rest down.
	 */
	const DEFERRED_FROM = 6;

	$effect(() => {
		const at = place();
		if (at !== restored) restored = undefined;
		if (width === 0 || outline.length === 0 || at === landed) return;
		landed = at;
		if (landing) untrack(() => void reveal(landing));
	});

	/** Opens what the address names and brings it into view: "go to lesson" lands here too. */
	async function reveal({ card, module }: NonNullable<typeof landing>) {
		expanded.add(card.section.id);
		if (module) folders.add(module.id);
		await tick();
		if (restored === place()) return;
		const behavior = reducedMotion.current ? 'instant' : 'smooth';
		if (module === undefined) {
			const section = document.getElementById(`section-${card.section.id}`);
			if (beside) return toTop(section);
			section?.scrollIntoView({ block: 'start', behavior });
			section?.querySelector<HTMLElement>('.toggle')?.focus({ preventScroll: true });
			return;
		}
		const row = document.getElementById(`cm-${module.id}`);
		for (let part = row?.closest('details'); part; part = part.parentElement?.closest('details')) {
			part.open = true;
		}
		row?.scrollIntoView({ block: 'center', behavior });
		row?.querySelector<HTMLElement>('a, button')?.focus({ preventScroll: true });
	}

	/** Another section starts at its beginning, wherever the reader had come to in the last one. */
	function toTop(section: HTMLElement | null) {
		if (!section) return;
		const line = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
		if (section.getBoundingClientRect().top < line) {
			section.scrollIntoView({ block: 'start', behavior: 'instant' });
		}
	}

	registerShortcuts(
		() => beside && outline.length > 1 && [{ keys: [['j'], ['k']], label: m.ui_keys_step() }]
	);

	/* J and K go from section to section, and so do the arrows in the list. */
	async function keydown(event: KeyboardEvent) {
		if (!beside || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
		if (isTypingTarget(event.target) || document.querySelector('dialog[open]')) return;
		const row =
			event.target instanceof Element ? event.target.closest('[data-section]') : undefined;
		const step =
			event.key === 'j' || (row && event.key === 'ArrowDown')
				? 1
				: event.key === 'k' || (row && event.key === 'ArrowUp')
					? -1
					: 0;
		if (step === 0) return;
		event.preventDefault();
		const index = outline.findIndex((card) => card.section.id === chosen);
		const next = outline[Math.min(outline.length - 1, Math.max(0, index + step))];
		if (next.section.id === chosen) return;
		await choose(next);
		const target = document.querySelector<HTMLElement>(`[data-section="${next.section.id}"]`);
		target?.focus({ preventScroll: true });
		target?.scrollIntoView({ block: 'nearest' });
	}

	const choose = (card: OutlineSection) =>
		goto(sectionPath(course.id, card.section.id), { replace: true, reset: false });
</script>

<svelte:head>
	<title>{m.course_tab_content()} · {course.title ?? m.course_loading()} · {m.app_name()}</title>
</svelte:head>

<svelte:window onkeydown={keydown} />
<svelte:document
	onvisibilitychange={() => {
		if (document.visibilityState === 'visible') now = new Date();
	}}
/>

{#snippet skeleton()}
	<div class="skeleton">
		<Skeleton width="32px" height="32px" radius="var(--r-sm)" />
		<span class="lines">
			<Skeleton width="60%" />
			<Skeleton width="32%" height="0.8em" />
		</span>
	</div>
{/snippet}

{#if contents.error && contents.data}
	<div class="notice">
		<ErrorState
			variant="stale"
			message={errorMessage(contents.error)}
			{updatedAt}
			onretry={contents.refresh}
			retrying={contents.refreshing}
		/>
	</div>
{/if}

<div bind:clientWidth={width}>
	{#if contents.status === 'error' && contents.error}
		<ErrorState
			title={m.course_content_failed()}
			message={errorMessage(contents.error)}
			onretry={contents.refresh}
			retrying={contents.refreshing}
		/>
	{:else if contents.data === undefined}
		<div
			class={['content', { beside }]}
			role="status"
			aria-busy="true"
			aria-label={m.course_loading()}
		>
			{#if gate.visible}
				<div class="sections">
					{#each { length: 6 }, index (index)}{@render skeleton()}{/each}
				</div>
				{#if beside}<Skeleton height="420px" radius="var(--r-lg)" />{/if}
			{/if}
		</div>
	{:else if outline.length === 0}
		<EmptyState
			size="cover"
			icon={IconBooksDuotone}
			title={m.course_content_empty_title()}
			body={m.course_content_empty_body()}
		/>
	{:else}
		<div class={['content', { beside }]}>
			{#if beside}
				<SectionList {outline} courseId={course.id} {done} {chosen} />
			{/if}
			<ol class="sections">
				{#each outline as card, index (card.section.id)}
					{@const id = card.section.id}
					<!-- Beside the list the others stay findable: the browser's find chooses theirs on a match. -->
					<li
						hidden={beside && id !== chosen ? 'until-found' : undefined}
						onbeforematch={beside ? () => void choose(card) : undefined}
					>
						<SectionCard
							{card}
							{beside}
							bind:open={
								() => expanded.has(id), (open) => (open ? expanded.add(id) : expanded.delete(id))
							}
							courseId={course.id}
							language={course.language}
							{progress}
							{lastSeen}
							{now}
							done={done.has(id)}
							deferred={index >= DEFERRED_FROM}
						/>
					</li>
				{/each}
			</ol>
		</div>
	{/if}
</div>

<FileDialogs />

<style>
	.notice {
		margin-block-end: var(--sp-5);
	}

	/* A storage that may only be slow (ErrorState): nothing to say yet. */
	.notice:empty {
		display: none;
	}

	.content {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--page-gap);
	}

	.beside {
		grid-template-columns: clamp(256px, 30%, 320px) minmax(0, 1fr);
		align-items: start;
	}

	/* One grouped surface, as Services' lists are: rows apart by a hairline, the ends rounded. */
	.sections {
		display: grid;
		gap: 2px;
		min-inline-size: 0;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* Those not chosen would keep their gaps. */
	.beside > ol.sections {
		display: block;
	}

	@media print {
		.beside {
			grid-template-columns: minmax(0, 1fr);
		}

		li[hidden] {
			display: list-item;
			content-visibility: visible;
		}
	}

	.skeleton {
		display: grid;
		grid-template-columns: 32px minmax(0, 1fr);
		align-items: center;
		gap: 14px;
		padding: 14px 16px;
		border-radius: var(--r-2xs);
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	.skeleton:first-child {
		border-start-start-radius: var(--r-lg);
		border-start-end-radius: var(--r-lg);
	}

	.skeleton:last-child {
		border-end-start-radius: var(--r-lg);
		border-end-end-radius: var(--r-lg);
	}

	.lines {
		display: grid;
		gap: 6px;
	}
</style>
