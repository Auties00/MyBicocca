<script lang="ts">
	import type { IsoDate } from '#lib/format/days.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { fullDate, weekdayNarrow } from '../format.ts';

	interface Props {
		days: readonly IsoDate[];
		today: IsoDate;
		/** Opens the day on its own. */
		onpick: (date: IsoDate) => void;
	}

	let { days, today, onpick }: Props = $props();
</script>

<div class="heads" style:--cols={days.length}>
	{#each days as day (day)}
		<button
			type="button"
			class={['head', { today: day === today }]}
			aria-current={day === today ? 'date' : undefined}
			onclick={() => onpick(day)}
		>
			<span class="sr-only">{m.calendar_open_day({ date: fullDate(day) })}</span>
			<span class="weekday" aria-hidden="true">{weekdayNarrow(day)}</span>
			<span class="number" aria-hidden="true">{Number(day.slice(8))}</span>
		</button>
	{/each}
</div>

<style>
	.heads {
		display: grid;
		grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
		padding-block: 4px 12px;
	}

	.head {
		/* A column of the narrow timeline: the window less its 38 px of hours and 8 px at the end. */
		--room: calc((100vw - 46px) / var(--cols));
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: center;
		gap: 4px;
		padding-block: 6px;
		border-radius: var(--r-md);
		color: var(--text);
		cursor: pointer;
		touch-action: manipulation;
	}

	.weekday {
		color: var(--text-muted);
		font: 600 0.6875rem / 1.2 var(--font-ui);
		font-size: min(0.6875rem, calc(var(--room) / 1.2));
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.number {
		display: grid;
		place-items: center;
		inline-size: min(32px, 100%);
		block-size: 32px;
		border-radius: var(--r-pill);
		font: 500 1rem / 1 var(--font-ui);
		/* Two digits are 1.2 em wide, and stay apart from the next day's. */
		font-size: min(1rem, calc(var(--room) / 1.5));
		font-variant-numeric: tabular-nums;
	}

	.today .weekday {
		color: var(--accent-text);
	}

	.today .number {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
	}

	@media (hover: hover) {
		.head:hover {
			background: var(--state-hover);
		}
	}

	.head:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -2px;
	}

	/* The circle grows with the number, and the number with its column's room. */
	:global(html[data-large-text]) .number {
		inline-size: min(max(32px, 1.6em), 100%);
		block-size: max(32px, 1.6em);
		font-size: min(1rem, 6.4vw, calc(var(--room) / 1.5));
	}
</style>
