<script lang="ts">
	import type { Snippet } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import type { Deadline } from '../deadlines.ts';
	import DeadlineCalendar from './DeadlineCalendar.svelte';

	interface Props {
		/** Every deadline, whatever the list beside shows of them. */
		deadlines: readonly Deadline[];
		today: Date;
		loading: boolean;
		/** Whether there is anything to put on the month. */
		month: boolean;
		/** The list, with its notices. */
		children: Snippet;
	}

	let { deadlines, today, loading, month, children }: Props = $props();
</script>

<!-- The deadlines, and from 880 px of page their month beside them: on the overview and on their own page. -->
<div class={['board', { month }]}>
	<div class="list">{@render children()}</div>
	{#if month}
		<aside class="aside" aria-label={m.services_calendar_label()}>
			{#if loading}
				<Skeleton height="372px" radius="var(--r-lg)" />
			{:else}
				<DeadlineCalendar {deadlines} {today} />
			{/if}
		</aside>
	{/if}
</div>

<style>
	.board,
	.list {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-5);
		align-items: start;
		min-inline-size: 0;
	}

	.aside {
		display: none;
	}

	/* Wide enough for the month beside the timeline. */
	@container page (width >= 880px) {
		.board.month {
			grid-template-columns: minmax(0, 1fr) 320px;
			column-gap: var(--sp-7);
		}

		.aside {
			display: block;
			position: sticky;
			inset-block-start: calc(var(--shell-inset-top) + var(--sp-4));
		}
	}

	@container page (width >= 1100px) {
		.board.month {
			grid-template-columns: minmax(0, 1fr) 340px;
			column-gap: var(--sp-8);
		}
	}
</style>
