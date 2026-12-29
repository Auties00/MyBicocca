<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import DiscussionRowSkeleton from './DiscussionRowSkeleton.svelte';

	/* Shown only while loading: the rows keep their space at once, their bars show after a moment. */
	const gate = new LoadingGate(() => true);
</script>

<ol class="rows" aria-busy="true" aria-label={m.forum_discussions_loading()}>
	{#each { length: 5 }, index (index)}
		<li class="row"><DiscussionRowSkeleton shown={gate.visible} {index} /></li>
	{/each}
</ol>

<style>
	.rows {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* Grouped as the list is. */
	.row {
		border-radius: var(--r-2xs);
		background: var(--surface);
	}

	.row:first-child {
		border-start-start-radius: var(--r-lg);
		border-start-end-radius: var(--r-lg);
	}

	.row:last-child {
		border-end-start-radius: var(--r-lg);
		border-end-end-radius: var(--r-lg);
	}
</style>
