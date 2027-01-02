<script lang="ts">
	import { weekDays, type IsoDate } from '#lib/format/days.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { fullDate, weekdayNarrow, weekdayShort } from '../format.ts';
	import type { CalendarEvent } from '../model.ts';

	interface Props {
		/** The selected day: the pill sits on it. */
		date: IsoDate;
		today: IsoDate;
		byDay: ReadonlyMap<IsoDate, readonly CalendarEvent[]>;
		/**
		 * While the day pages are dragged: how far from the day `from` toward the next day (positive)
		 * or previous one. It says nothing about any other day: drawn once with the new day and the old
		 * drag, the pill would stand a day too far and glide back.
		 */
		drag?: { from: IsoDate; by: number };
		/** Weekday names in full ("Lun") rather than initials. */
		wide?: boolean;
		onpick: (date: IsoDate) => void;
	}

	let { date, today, byDay, drag, wide = false, onpick }: Props = $props();

	const days = $derived(weekDays(date));
	const index = $derived(days.indexOf(date));
	const dragged = $derived(drag?.from === date ? drag.by : 0);
	const position = $derived(Math.min(6, Math.max(0, index + dragged)));
	/** The day the pill covers most of: its text is the one drawn for it, also under a finger. */
	const covered = $derived(days[Math.round(position)]);

	function dayLabel(day: IsoDate): string {
		const count = byDay.get(day)?.length ?? 0;
		return [
			fullDate(day),
			day === today ? m.calendar_today_suffix() : null,
			count > 0 ? m.calendar_event_count({ count }) : m.calendar_no_events()
		]
			.filter(Boolean)
			.join(', ');
	}
</script>

<div class={['strip', { wide }]} style:--pos={position} style:--dragging={dragged === 0 ? 0 : 1}>
	<!-- Another week's days are other buttons: the pill stands on its day there, it does not cross them. -->
	{#key days[0]}
		<span class="pill" aria-hidden="true"></span>
	{/key}
	{#each days as day (day)}
		{@const busy = (byDay.get(day)?.length ?? 0) > 0}
		<button
			type="button"
			class={['day', { selected: day === covered, today: day === today }]}
			aria-pressed={day === date}
			onclick={() => onpick(day)}
		>
			<span class="sr-only">{dayLabel(day)}</span>
			<span class="weekday" aria-hidden="true">{wide ? weekdayShort(day) : weekdayNarrow(day)}</span
			>
			<span class="number" aria-hidden="true">{Number(day.slice(8))}</span>
			<span class={['dot', { busy }]} aria-hidden="true"></span>
		</button>
	{/each}
</div>

<style>
	.strip {
		position: relative;
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 2px;
		isolation: isolate;
	}

	.pill {
		position: absolute;
		inset-block: 0;
		inset-inline-start: 0;
		inline-size: calc((100% - 12px) / 7);
		border-radius: var(--r-pill);
		background: var(--accent);
		transform: translateX(calc(var(--pos) * (100% + 2px)));
		transition: transform calc(var(--dur-spring) * (1 - var(--dragging))) var(--spring-standard);
		z-index: -1;
	}

	.wide .pill {
		border-radius: var(--r-md);
	}

	.day {
		/* A seventh of the narrow layout's strip: the window less its margins and 54 px of hours and gaps. */
		--room: calc((100vw - 54px - var(--gutter)) / 7);
		display: grid;
		justify-items: center;
		align-content: center;
		gap: 2px;
		block-size: 60px;
		border-radius: var(--r-pill);
		color: var(--text);
		cursor: pointer;
		touch-action: manipulation;
		transition: color var(--dur-fast) var(--ease-out);
	}

	.wide .day {
		block-size: 56px;
		border-radius: var(--r-md);
	}

	.weekday {
		color: var(--text-muted);
		font: 600 0.6875rem / 1.2 var(--font-ui);
		font-size: min(0.6875rem, var(--room));
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.number {
		font: 500 0.9375rem / 1.2 var(--font-ui);
		/* Two digits are 1.2 em wide, up to 1.3 in Safari 15, which rounds their size. */
		font-size: min(0.9375rem, calc(var(--room) / 1.3));
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.today .number {
		color: var(--accent-text);
		font-weight: 700;
	}

	.selected,
	.selected .weekday,
	.selected .number {
		color: var(--on-accent);
	}

	.dot {
		inline-size: 4px;
		block-size: 4px;
		border-radius: 50%;
	}

	.dot.busy {
		background: currentColor;
		opacity: 0.5;
	}

	@media (hover: hover) {
		.day:not(.selected):hover {
			background: var(--state-hover);
		}
	}

	.day:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	/* Grows with its two lines. */
	:global(html[data-large-text]) .number {
		font-size: min(0.9375rem, 6.6vw, 28px, calc(var(--room) / 1.3));
	}

	:global(html[data-large-text]) .day,
	:global(html[data-large-text]) .wide .day {
		block-size: auto;
		min-block-size: 60px;
		padding-block: 6px;
	}
</style>
