<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import IconBooks from '~icons/ph/books-duotone';
	import IconCursorClick from '~icons/ph/cursor-click';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Chip from '#lib/ui/Chip.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import { reducedMotion } from '#lib/ui/media.ts';
	import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { setCourseFrame } from '../courseFrame.ts';
	import { Libretto } from '../libretto.svelte.ts';
	import { profileIsPage, profilePane } from '../pane.svelte.ts';
	import { prerequisitesQuery } from '../queries.ts';
	import { groupByYear, type LibrettoRow } from '../transcript.ts';
	import CourseDetail from './CourseDetail.svelte';
	import { courseHref, staleMessage, yearAnchor, yearTitle, type LibrettoView } from './labels.ts';
	import LibrettoYear from './LibrettoYear.svelte';

	interface Props {
		/** The libretto's address: `?view=credits` lists the credits, `?course=` opens one beside it. */
		url: URL;
	}

	let { url }: Props = $props();

	/** From this width of the list, on the Profile's page, a course opens beside the list. */
	const SPLIT_WIDTH = 840;

	const libretto = new Libretto();
	const view = $derived<LibrettoView>(
		url.searchParams.get('view') === 'credits' ? 'credits' : 'grades'
	);
	/* Passed courses as on a paper libretto, by date. */
	const groups = $derived(libretto.plan && groupByYear(libretto.plan, 'date'));
	const pendingIds = $derived(
		libretto.plan?.filter((row) => row.state !== 'passed').map((row) => row.id) ?? []
	);
	const prerequisites = query(
		() => libretto.scope && pendingIds.length > 0 && prerequisitesQuery(libretto.scope, pendingIds)
	);

	let width = $state(0);
	/* Beside the list only on the Profile's own page: the pane over a page has no room for two. */
	const split = $derived(width >= SPLIT_WIDTH && profileIsPage());
	const selected = $derived(Number(url.searchParams.get('course')) || undefined);

	/* No room beside the list (a narrower window): the course opens on a page of its own instead. */
	$effect(() => {
		if (width === 0 || split || selected === undefined || !profileIsPage()) return;
		void goto(courseHref({ id: selected }, view), { replaceState: true });
	});

	/* The course beside the list sits in a column of its own, its actions inline. */
	setCourseFrame({
		docked: true,
		inline: true,
		back: { href: resolve('profile/exams'), label: m.profile_libretto_title() }
	});

	/** The libretto with `row` open beside it, in the view on screen. */
	function besideHref(row: LibrettoRow) {
		const query = [view === 'credits' ? 'view=credits' : undefined, `course=${row.id}`]
			.filter((part) => part !== undefined)
			.join('&');
		return resolve(`profile/exams?${query}`);
	}

	/* A year linked from the Profile comes into view once its rows are there. */
	let root = $state<HTMLElement>();
	$effect(() => {
		const hash = url.hash.slice(1);
		if (!root || !hash || groups === undefined) return;
		root.querySelector(`#${CSS.escape(hash)}`)?.scrollIntoView({ block: 'start' });
	});

	function jumpTo(year: number) {
		root?.querySelector(`#${CSS.escape(yearAnchor(year))}`)?.scrollIntoView({
			block: 'start',
			behavior: reducedMotion.current ? 'auto' : 'smooth'
		});
	}

	function setView(next: LibrettoView) {
		const query = [
			next === 'credits' ? 'view=credits' : undefined,
			split && selected ? `course=${selected}` : undefined
		]
			.filter((part) => part !== undefined)
			.join('&');
		profilePane.show(query ? resolve(`profile/exams?${query}`) : resolve('profile/exams'));
	}
</script>

<div class="libretto" bind:this={root} bind:clientWidth={width}>
	{#if libretto.staleError}
		<ErrorState
			variant="stale"
			message={staleMessage(libretto.staleError)}
			updatedAt={libretto.updatedAt}
			onretry={libretto.refresh}
			retrying={libretto.refreshing}
		/>
	{/if}

	{#if libretto.failed}
		<ErrorState
			title={m.profile_load_error()}
			message={libretto.error ? errorMessage(libretto.error) : m.profile_refresh_error()}
			onretry={libretto.refresh}
			retrying={libretto.refreshing}
		/>
	{:else if groups === undefined}
		<div class="loading" aria-busy="true">
			{#each [7, 9, 6] as count, group (group)}
				<div class="skeleton-group">
					<Skeleton height="76px" radius="var(--r-lg)" />
					{#each { length: count }, index (index)}
						<Skeleton height="60px" radius="var(--r-2xs)" />
					{/each}
				</div>
			{/each}
		</div>
	{:else if groups.length === 0}
		<EmptyState
			size="panel"
			icon={IconBooks}
			title={m.profile_libretto_empty_title()}
			body={m.profile_libretto_empty_body()}
		>
			{#snippet action()}
				<Button href={resolve('services/study-plan')}>{m.profile_libretto_empty_action()}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<div class={['board', { split }]}>
			<div class="list">
				<!-- The years to jump to, and what the rows show: one bar over the list. -->
				<div class="toolbar">
					{#if groups.length > 1}
						<nav class="years" aria-label={m.profile_years_label()}>
							{#each groups as group (group.year)}
								<Chip size="sm" onclick={() => jumpTo(group.year)}>{yearTitle(group.year)}</Chip>
							{/each}
						</nav>
					{/if}
					<div class="view">
						<SegmentedControl
							label={m.profile_view_label()}
							options={[
								{ value: 'grades', label: m.profile_grades() },
								{ value: 'credits', label: m.profile_credits() }
							]}
							value={view}
							onchange={setView}
						/>
					</div>
				</div>
				{#each groups as group (group.year)}
					<LibrettoYear
						{group}
						{view}
						prerequisites={prerequisites.data}
						selected={split ? selected : undefined}
						beside={split ? { href: besideHref } : undefined}
					/>
				{/each}
			</div>

			{#if split}
				<aside class="detail" aria-label={m.profile_course_label()}>
					{#if selected}
						{#key selected}
							<CourseDetail id={selected} />
						{/key}
					{:else}
						<EmptyState
							size="panel"
							icon={IconCursorClick}
							title={m.profile_libretto_pick_title()}
							body={m.profile_libretto_pick_body()}
						/>
					{/if}
				</aside>
			{/if}
		</div>
	{/if}
</div>

<style>
	.libretto,
	.loading {
		display: grid;
		gap: var(--sp-6);
		container: libretto / inline-size;
	}

	.skeleton-group {
		display: grid;
		gap: 2px;
	}

	.board,
	.list {
		display: grid;
		gap: var(--sp-6);
		align-items: start;
		min-inline-size: 0;
	}

	/* The rows measure the list, not the page: beside a course it is a narrow column. */
	.list {
		container: libretto / inline-size;
	}

	/* Phones: the switch across the width, the years under it in a row that scrolls. */
	.toolbar {
		display: grid;
		gap: var(--sp-3);
	}

	.view {
		display: grid;
	}

	.years {
		display: flex;
		gap: var(--sp-2);
		order: 1;
		margin-inline: calc(-1 * var(--sp-1));
		padding: var(--sp-1);
		overflow-x: auto;
		scrollbar-width: none;
	}

	.years::-webkit-scrollbar {
		display: none;
	}

	/* Wider: the years on the left, the switch on the right, on one line. */
	@container libretto (width >= 520px) {
		.toolbar {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
		}

		.years {
			flex-wrap: wrap;
			order: 0;
			overflow: visible;
		}

		.view {
			margin-inline-start: auto;
		}
	}

	/*
	 * The Profile's page, wide: the list on the left, the open course beside it, held in view while
	 * the list scrolls.
	 */
	.board.split {
		grid-template-columns: minmax(360px, 5fr) minmax(0, 6fr);
		column-gap: var(--sp-7);
	}

	.detail {
		position: sticky;
		inset-block-start: calc(var(--shell-inset-top) + var(--sp-4));
		max-block-size: calc(100dvh - var(--shell-inset-top) - var(--sp-8));
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: var(--sp-5);
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--inner-light);
		scrollbar-width: thin;
	}

	.board.split .toolbar {
		display: grid;
		justify-content: stretch;
	}

	.board.split .years {
		order: 1;
	}

	.board.split .view {
		margin-inline-start: 0;
	}
</style>
