<script lang="ts">
	import type { Snippet } from 'svelte';
	import IconCaretDown from '~icons/ph/caret-down';
	import IconCaretRight from '~icons/ph/caret-right';
	import type { IsoDate } from '#lib/format/days.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { clockTime, displayTitle, shortDate, timeRange } from '../format.ts';
	import {
		isAllDay,
		isInProgress,
		isPointInTime,
		locationLine,
		type CalendarEvent
	} from '../model.ts';
	import { eventSwatch, type CalendarColors } from '../palette.ts';

	/**
	 * One event of a list, as the day's agenda shows it: its colour, title, time and place. Put it in
	 * a `ul` with no bullets and a 2 px gap: the first and last rows round the list's corners.
	 */
	interface Props {
		event: CalendarEvent;
		today: IsoDate;
		/** The minute of the day now, for what is in progress. */
		minute: number;
		/** Its date before its time, as in a list of several days. */
		withDate?: boolean;
		/** The event whose details are open beside the list. */
		selected?: boolean;
		/** Unfolds its details in place (`children`) instead of opening them. */
		expandable?: boolean;
		/** Unfolded. */
		open?: boolean;
		/**
		 * Marks the row as the event's card (`data-event`), which its popover anchors to and focus
		 * returns to. Off for a row that goes away as the event opens.
		 */
		anchor?: boolean;
		colors?: CalendarColors;
		/** The details, unfolded under the row. */
		children?: Snippet;
		onactivate: (event: CalendarEvent, row: HTMLElement) => void;
	}

	let {
		event,
		today,
		minute,
		withDate = false,
		selected = false,
		expandable = false,
		open = false,
		anchor = true,
		colors,
		children,
		onactivate
	}: Props = $props();

	const swatch = $derived(eventSwatch(event, isInProgress(event, today, minute), colors));
	const place = $derived(locationLine(event));
	const time = $derived(
		[
			withDate ? shortDate(event.date) : '',
			isAllDay(event)
				? m.calendar_all_day()
				: isPointInTime(event)
					? m.calendar_detail_by_time({ time: clockTime(event.start) })
					: timeRange(event)
		]
			.filter(Boolean)
			.join(' · ')
	);
</script>

<li
	class={['row', 'calendar-swatch', { open, selected }]}
	style:--sw-h={swatch.hue}
	style:--sw-c={swatch.chroma}
>
	<button
		type="button"
		class="summary"
		aria-expanded={expandable ? open : undefined}
		aria-current={selected ? 'true' : undefined}
		data-event={anchor ? event.id : undefined}
		onclick={(click) => onactivate(event, click.currentTarget)}
	>
		<span class="text">
			<span class={['title', { struck: event.cancelled }]} lang="it">{displayTitle(event)}</span>
			<span class="sub">
				{#if event.cancelled}<span class="cancelled">{m.calendar_detail_cancelled()}</span>
					·
				{/if}{time}
			</span>
			{#if place}<span class="sub">{place}</span>{/if}
		</span>
		{#if expandable}
			<IconCaretDown class="chevron" aria-hidden="true" />
		{:else}
			<IconCaretRight class="chevron" aria-hidden="true" />
		{/if}
	</button>
	{#if open && children}
		<div class="inline">{@render children()}</div>
	{/if}
</li>

<style>
	/* A step above the sheet or pane they sit on, in both themes. */
	.row {
		position: relative;
		overflow: hidden;
		border-radius: var(--r-2xs);
		background: light-dark(var(--g3), var(--g4));
		transition:
			border-radius var(--dur-spring) var(--spring-standard),
			background-color var(--dur-base) var(--ease-out);
	}

	.row:first-child {
		border-start-start-radius: var(--tile-radius, var(--r-lg));
		border-start-end-radius: var(--tile-radius, var(--r-lg));
	}

	.row:last-child {
		border-end-start-radius: var(--tile-radius, var(--r-lg));
		border-end-end-radius: var(--tile-radius, var(--r-lg));
	}

	.row.open {
		margin-block: 4px;
		border-radius: var(--tile-radius, var(--r-lg));
		background: light-dark(var(--g4), var(--g5));
	}

	.row.selected {
		background: var(--sw-container);
	}

	.row::before {
		content: '';
		position: absolute;
		inset-block: 12px;
		inset-inline-start: 0;
		inline-size: 3px;
		border-radius: 0 3px 3px 0;
		background: var(--sw-accent);
	}

	.summary {
		display: flex;
		align-items: center;
		gap: 12px;
		inline-size: 100%;
		min-block-size: 64px;
		padding: 12px 14px 12px 18px;
		color: var(--text);
		text-align: start;
		cursor: pointer;
	}

	/*
	 * Hover is a solid step up the ramp, not a wash of the text colour: in the light theme an 8%
	 * wash over g3 leaves the muted lines at 4.48:1. Muted on g4 is 4.90:1 at worst (light), on g5
	 * 4.58:1; on a selected row the lines take the event's own muted ink, 6.28:1 on its hover tone.
	 */
	@media (hover: hover) {
		.summary:hover {
			background: light-dark(var(--g4), var(--g5));
		}

		.open .summary:hover {
			background: light-dark(var(--g5), var(--g6));
		}

		.selected .summary:hover {
			background: var(--sw-container-hover);
		}
	}

	.selected .sub {
		color: var(--sw-ink-muted);
	}

	.summary:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -2px;
		border-radius: inherit;
	}

	.text {
		flex: 1;
		display: grid;
		gap: 2px;
		min-inline-size: 0;
	}

	.title {
		overflow: hidden;
		font: var(--type-title-s);
		font-size: 0.9375rem;
		letter-spacing: var(--track-title-s);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.struck {
		text-decoration: line-through;
	}

	.sub {
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		font-variant-numeric: tabular-nums;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.cancelled {
		color: var(--danger);
		font-weight: 600;
	}

	.summary :global(.chevron) {
		flex: none;
		inline-size: 18px;
		block-size: 18px;
		color: var(--text-muted);
		transition: transform var(--dur-spring) var(--spring-standard);
	}

	.open .summary :global(.chevron) {
		transform: rotate(180deg);
	}

	.inline {
		padding: 0 14px 16px 18px;
	}

	/* A name is never cut: in enlarged text and on a phone less than 390 px wide its row grows. */
	:global(html[data-large-text]) .title,
	:global(html[data-large-text]) .sub {
		white-space: normal;
	}

	@media (width < 390px) {
		.title,
		.sub {
			white-space: normal;
		}
	}
</style>
