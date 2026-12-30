<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate, goto, snapshot } from '$app/navigation';
	import { resolve } from '$app/paths';
	import IconFoldAll from '~icons/ph/arrows-in-line-vertical';
	import IconOpenAll from '~icons/ph/arrows-out-line-vertical';
	import IconBooks from '~icons/ph/books-duotone';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import { centreRow } from '#lib/ui/centreRow.ts';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import ListDetail from '#lib/ui/ListDetail.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { setCourseFrame } from '../courseFrame.ts';
	import { YearFolds } from '../folds.svelte.ts';
	import { Libretto } from '../libretto.svelte.ts';
	import { profileIsPage } from '../pane.svelte.ts';
	import { prerequisitesQuery } from '../queries.ts';
	import { groupByYear, latestRow, openYears, type LibrettoRow } from '../transcript.ts';
	import CourseDetail from './CourseDetail.svelte';
	import { courseHref, staleMessage, yearAnchor } from './labels.ts';
	import LibrettoYear from './LibrettoYear.svelte';

	interface Props {
		/** The libretto's address: `?course=` opens a course beside it. */
		url: URL;
	}

	let { url }: Props = $props();

	const libretto = new Libretto();
	/* Passed courses as on a paper libretto, by date. */
	const groups = $derived(libretto.plan && groupByYear(libretto.plan, 'date'));
	const pendingIds = $derived(
		libretto.plan?.filter((row) => row.state !== 'passed').map((row) => row.id) ?? []
	);
	const prerequisites = query(
		() => libretto.scope && pendingIds.length > 0 && prerequisitesQuery(libretto.scope, pendingIds)
	);

	/* The pane over a page has no room for a list and a course: ListDetail finds that by its width. */
	let twoPanes = $state<boolean>();
	const selected = $derived(Number(url.searchParams.get('course')) || undefined);
	const latest = $derived(groups && latestRow(groups)?.id);
	/* With room for both the course passed last stands beside the list until one is picked. */
	const shown = $derived(selected ?? (twoPanes ? latest : undefined));

	/*
	 * J and K go on from the course beside the list, but only once the page has opened: until then the
	 * focus belongs to the page's title.
	 */
	let arrived = $state(false);
	afterNavigate(() => {
		arrived = true;
	});
	const current = $derived(selected ?? (arrived ? shown : undefined));

	/* No room beside the list (a narrower window): the course opens on a page of its own instead. */
	$effect(() => {
		if (twoPanes !== false || selected === undefined || !profileIsPage()) return;
		void goto(courseHref({ id: selected }), { replaceState: true });
	});

	/* Alone in its column the list is several windows long: its years open and close. */
	const folds = $derived(twoPanes !== true);
	const years = $derived(groups?.map(({ year }) => year) ?? []);
	const yearFolds = new YearFolds(() => openYears(groups ?? []));
	const allOpen = $derived(years.every((year) => yearFolds.isOpen(year)));
	snapshot({
		capture: () => yearFolds.capture(),
		restore: (state: [number, boolean][]) => yearFolds.restore(state)
	});

	/* The course beside the list sits in a column of its own, its actions inline. */
	setCourseFrame({
		docked: true,
		inline: true,
		back: { href: resolve('profile/exams'), label: m.profile_libretto_title() }
	});

	/** The libretto with `row` open beside it. */
	function besideHref(row: Pick<LibrettoRow, 'id'>) {
		return resolve(`profile/exams?course=${row.id}`);
	}

	/* A year linked from the Profile opens and comes into view, once, when its rows are there. */
	let listNode = $state<HTMLElement>();
	let linked: string | undefined;
	$effect(() => {
		const hash = url.hash.slice(1);
		if (!listNode || !hash || hash === linked || groups === undefined) return;
		linked = hash;
		const target = groups.find(({ year }) => yearAnchor(year) === hash);
		if (!target) return;
		yearFolds.set(target.year, true);
		void tick().then(() =>
			listNode?.querySelector(`#${CSS.escape(hash)}`)?.scrollIntoView({ block: 'start' })
		);
	});

	/* A course opened by a link can sit far down the list: its row comes into view once, centred. */
	let revealed = false;
	$effect(() => {
		if (revealed || !twoPanes || !listNode || !groups || selected === undefined) return;
		revealed = true;
		/* The list's pane, which scrolls on its own beside the detail. */
		const pane = listNode.closest<HTMLElement>('[data-tab-scroll]');
		if (pane) centreRow(pane, besideHref({ id: selected }));
	});
</script>

{#snippet list()}
	<div class={['list', { folds }]} bind:this={listNode}>
		{#if folds && years.length > 1}
			<div class="all">
				<Button
					variant="ghost"
					size="sm"
					icon={allOpen ? IconFoldAll : IconOpenAll}
					onclick={() => yearFolds.setAll(years, !allOpen)}
				>
					{allOpen ? m.profile_years_collapse() : m.profile_years_expand()}
				</Button>
			</div>
		{/if}
		{#each groups ?? [] as group (group.year)}
			<LibrettoYear
				{group}
				prerequisites={prerequisites.data}
				selected={shown}
				beside={twoPanes ? { href: besideHref } : undefined}
				{folds}
				bind:open={() => yearFolds.isOpen(group.year), (open) => yearFolds.set(group.year, open)}
			/>
		{/each}
	</div>
{/snippet}

{#snippet course(id: number)}
	{#key id}
		<CourseDetail {id} closable={selected !== undefined} />
	{/key}
{/snippet}

{#snippet picked()}{#if selected}{@render course(selected)}{/if}{/snippet}
{#snippet first()}{#if latest}{@render course(latest)}{/if}{/snippet}

<div class="libretto">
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
			size={profileIsPage() ? 'page' : 'panel'}
			icon={IconBooks}
			title={m.profile_libretto_empty_title()}
			body={m.profile_libretto_empty_body()}
		>
			{#snippet action()}
				<Button href={resolve('services/study-plan')}>{m.profile_libretto_empty_action()}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<!-- A course stands beside the list only on the Profile's own page: elsewhere it is a page or the pane. -->
		<ListDetail
			{list}
			detail={selected !== undefined && twoPanes !== false ? picked : undefined}
			placeholder={first}
			listWidth={320}
			detailMin={480}
			bind:twoPanes
			listLabel={m.profile_libretto_title()}
			detailLabel={m.profile_course_label()}
			current={current === undefined ? undefined : besideHref({ id: current })}
			items={groups.flatMap((group) => group.rows.map(besideHref))}
			closeHref={resolve('profile/exams')}
		/>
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

	/* Beside a course the years are groups of one list, alone cards that open. */
	.list {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-6);
	}

	.folds {
		gap: var(--sp-3);
	}

	/* Its words end where the cards do. */
	.all {
		display: flex;
		justify-content: flex-end;
		margin-block: calc(-1 * var(--sp-2)) calc(-1 * var(--sp-1));
		margin-inline-end: -10px;
	}

	/* On paper blocks: from the second sheet of a grid on Firefox prints no icon (ListDetail). */
	@media print {
		@supports (-moz-appearance: none) {
			.libretto {
				display: block;
			}

			.libretto > :global(* + *) {
				margin-block-start: var(--sp-6);
			}
		}
	}
</style>
