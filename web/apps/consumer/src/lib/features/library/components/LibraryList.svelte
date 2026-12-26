<script lang="ts">
	import type { AffluencesSiteCard } from '@mybicocca/data-api/affluences';
	import IconBooks from '~icons/ph/books-duotone';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import type { Query } from '#lib/data/query.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import type { Library } from '../model.ts';
	import LibraryCard from './LibraryCard.svelte';
	import LibraryCardSkeleton from './LibraryCardSkeleton.svelte';

	interface Props {
		libraries: Query<AffluencesSiteCard[]>;
		/** The bookable ones in their order; undefined while they load. */
		list: readonly Library[] | undefined;
		onrefresh: () => void;
		refreshing: boolean;
		/** Beside other things on a page, not a page of its own: always two to a row, where they fit. */
		part?: boolean;
	}

	let { libraries, list, onrefresh, refreshing, part = false }: Props = $props();

	const gate = new LoadingGate(() => list === undefined && !libraries.error);
</script>

{#if libraries.error && !libraries.data}
	<ErrorState
		title={m.library_libraries_loading_failed()}
		message={errorMessage(libraries.error)}
		onretry={onrefresh}
		retrying={refreshing}
	/>
{:else if list === undefined}
	<ul class={['libraries', { part }]} aria-busy="true" aria-label={m.library_libraries_heading()}>
		{#each { length: 2 }, index (index)}
			<li class={{ hidden: !gate.visible }}><LibraryCardSkeleton /></li>
		{/each}
	</ul>
{:else}
	{#if libraries.error}
		<ErrorState
			variant="stale"
			message={errorMessage(libraries.error)}
			updatedAt={libraries.updatedAt ? new Date(libraries.updatedAt) : undefined}
			onretry={onrefresh}
			retrying={refreshing}
		/>
	{/if}
	{#if list.length === 0}
		<EmptyState
			size={part ? 'section' : 'page'}
			icon={IconBooks}
			title={m.library_no_libraries()}
			body={m.library_no_libraries_body()}
		/>
	{:else}
		<ul class={['libraries', { part }]} role="list" aria-label={m.library_libraries_heading()}>
			{#each list as library, index (library.id)}
				<li><LibraryCard {library} eager={index < 2} updatedAt={libraries.updatedAt} /></li>
			{/each}
		</ul>
	{/if}
{/if}

<style>
	.libraries {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
		gap: var(--sp-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* More than a third of the row each: never three places for two libraries. */
	.part {
		grid-template-columns: repeat(auto-fill, minmax(min(100%, max(14rem, 34%)), 1fr));
	}

	.libraries > li {
		display: grid;
	}

	/* Holds the skeleton's place before it shows, so nothing moves when it does. */
	.hidden {
		visibility: hidden;
	}
</style>
