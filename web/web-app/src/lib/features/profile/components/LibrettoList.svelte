<script lang="ts">
	import { resolve } from '$app/paths';
	import IconBooks from '~icons/ph/books-duotone';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { Libretto } from '../libretto.svelte.ts';
	import { profilePane } from '../pane.svelte.ts';
	import { prerequisitesQuery } from '../queries.ts';
	import { groupByYear } from '../transcript.ts';
	import { staleMessage, type LibrettoView } from './labels.ts';
	import LibrettoYear from './LibrettoYear.svelte';

	interface Props {
		/** The libretto's address in the Profile pane: `?view=credits` lists the credits. */
		url: URL;
	}

	let { url }: Props = $props();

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

	/* A year linked from the Profile comes into view once its rows are there. */
	let root = $state<HTMLElement>();
	$effect(() => {
		const hash = url.hash.slice(1);
		if (!root || !hash || groups === undefined) return;
		root.querySelector(`#${CSS.escape(hash)}`)?.scrollIntoView({ block: 'start' });
	});

	function setView(next: LibrettoView) {
		profilePane.show(
			next === 'credits' ? resolve('profile/exams?view=credits') : resolve('profile/exams')
		);
	}
</script>

<div class="libretto" bind:this={root}>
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
		<SegmentedControl
			label={m.profile_view_label()}
			full
			options={[
				{ value: 'grades', label: m.profile_grades() },
				{ value: 'credits', label: m.profile_credits() }
			]}
			value={view}
			onchange={setView}
		/>
		{#each groups as group (group.year)}
			<LibrettoYear {group} {view} prerequisites={prerequisites.data} />
		{/each}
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
</style>
