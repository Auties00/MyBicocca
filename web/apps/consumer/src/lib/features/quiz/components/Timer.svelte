<script lang="ts">
	import { untrack } from 'svelte';
	import IconTimer from '~icons/ph/timer';
	import { formatClock, formatClockLong } from '#lib/features/course/format.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { TimerPhase } from '../model.ts';

	interface Props {
		/** Milliseconds left. */
		left: number;
		phase: TimerPhase;
	}

	let { left, phase }: Props = $props();

	const seconds = $derived(Math.ceil(left / 1000));
	// The longest it gets, as it only runs down: its room stays when an hour ends, and so does the page.
	const longest = untrack(() => formatClock(seconds));
</script>

<span
	class={['timer', phase]}
	role="timer"
	aria-label={m.quiz_time_left({ time: formatClockLong(seconds) })}
>
	<IconTimer aria-hidden="true" />
	<span class="clock" data-longest={longest} aria-hidden="true">{formatClock(seconds)}</span>
</span>

<style>
	/* The time is whole whatever stands beside it: base.css lets everything else shrink. */
	.timer {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: 6px;
		min-block-size: 32px;
		padding: 4px 12px 4px 10px;
		border-radius: var(--r-pill);
		background: var(--surface-sunken);
		color: var(--text);
		font: var(--type-ui-strong);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		transition:
			background-color var(--dur-base) var(--ease-out),
			color var(--dur-base) var(--ease-out);
	}

	.clock {
		display: inline-grid;
		justify-items: end;
	}

	.clock::before {
		content: attr(data-longest);
		block-size: 0;
		overflow: hidden;
		visibility: hidden;
	}

	.timer :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	/* A page zoomed to 200% or 300%: "1:29:13" needs the room, and the page may not be wider than the window. */
	@media (width < 320px) {
		.timer {
			padding-inline: 10px;
		}

		.timer :global(svg) {
			display: none;
		}
	}

	.warning {
		background: var(--warning-container);
		color: var(--on-warning-container);
	}

	.danger,
	.expired {
		background: var(--danger-solid);
		color: oklch(100% 0 0);
	}

	.danger :global(svg) {
		animation: tick 1s steps(2, jump-none) infinite;
	}

	@keyframes tick {
		to {
			opacity: 0.35;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.danger :global(svg) {
			animation: none;
		}
	}
</style>
