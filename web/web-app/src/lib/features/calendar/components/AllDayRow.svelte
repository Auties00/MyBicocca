<script lang="ts">
	import type { IsoDate } from '#lib/format/days.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { displayTitle, kindLabel } from '../format.ts';
	import { compactLabel, type CalendarEvent } from '../model.ts';
	import { eventSwatch, type CalendarColors } from '../palette.ts';

	interface Props {
		/** The page's days, in the timeline's columns. */
		days: readonly IsoDate[];
		/** Each day's all-day events. */
		byDay: ReadonlyMap<IsoDate, readonly CalendarEvent[]>;
		/** The lines every page keeps, so the pages of a swipe line up. */
		lines: number;
		/** Placeholders where the chips go, as the cards below wait too. */
		loading?: boolean;
		colors?: CalendarColors;
		selectedId: string | null;
		onopen: (event: CalendarEvent, chip: HTMLElement) => void;
	}

	let { days, byDay, lines, loading = false, colors, selectedId, onopen }: Props = $props();

	function label(event: CalendarEvent): string {
		const continues = event.source === 'user' ? event : null;
		return [
			event.cancelled ? m.calendar_detail_cancelled() : null,
			displayTitle(event),
			kindLabel(event),
			m.calendar_all_day(),
			continues?.continuesBefore ? m.calendar_continues_before() : null,
			continues?.continuesAfter ? m.calendar_continues_after() : null
		]
			.filter(Boolean)
			.join(', ');
	}
</script>

<!-- Above the hours: the events that fill a day, each in its day's column. -->
<div class="row" role="group" aria-label={m.calendar_all_day_label()} style:--lines={lines}>
	{#each days as day (day)}
		<ul class="day">
			{#if loading}
				{#each byDay.get(day) ?? [] as event (event.id)}
					<li class="placeholder"><Skeleton width="100%" height="20px" radius="6px" /></li>
				{/each}
			{:else}
				{#each byDay.get(day) ?? [] as event (event.id)}
					{@const swatch = eventSwatch(event, false, colors)}
					{@const span = event.source === 'user' ? event : null}
					<li>
						<button
							type="button"
							class={[
								'chip',
								'calendar-swatch',
								{
									before: span?.continuesBefore,
									after: span?.continuesAfter,
									cancelled: event.cancelled,
									selected: event.id === selectedId
								}
							]}
							style:--sw-h={swatch.hue}
							style:--sw-c={swatch.chroma}
							style:anchor-name={event.id === selectedId ? '--calendar-event' : undefined}
							data-event={event.id}
							aria-label={label(event)}
							onclick={(click) => onopen(event, click.currentTarget)}
						>
							<span class="title" lang="it" aria-hidden="true">{displayTitle(event)}</span>
							<span class="short" aria-hidden="true">{compactLabel(event)}</span>
						</button>
					</li>
				{/each}
			{/if}
		</ul>
	{/each}
</div>

<style>
	.row {
		display: grid;
		grid-template-columns: var(--day-cols, repeat(var(--cols), minmax(0, 1fr)));
		/* Room for the most lines any page needs: 20px each, 2px apart, 4px around. */
		min-block-size: calc(var(--lines) * 22px + 6px);
		padding-block: 4px 2px;
		border-block-end: 1px solid var(--hairline);
	}

	.day {
		container-type: inline-size;
		display: grid;
		align-content: start;
		gap: 2px;
		min-inline-size: 0;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.day li {
		display: flex;
		min-inline-size: 0;
	}

	.placeholder {
		margin-inline: 2px;
	}

	.chip {
		display: flex;
		flex: 1;
		align-items: center;
		min-inline-size: 0;
		block-size: 20px;
		margin-inline: 2px;
		padding-inline: 8px 6px;
		border-radius: 6px;
		background: var(--sw-container);
		color: var(--sw-ink);
		font: 600 0.6875rem / 1 var(--font-ui);
		text-align: start;
		box-shadow: inset 3px 0 0 var(--sw-accent);
		cursor: pointer;
		touch-action: manipulation;
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	/* A span across days runs edge to edge between them, its accent only where it starts. */
	.chip.before {
		margin-inline-start: 0;
		border-start-start-radius: 0;
		border-end-start-radius: 0;
		box-shadow: none;
	}

	.chip.after {
		margin-inline-end: 0;
		border-start-end-radius: 0;
		border-end-end-radius: 0;
	}

	@media (hover: hover) {
		.chip:hover {
			background: var(--sw-container-hover);
			transition-duration: 0s;
		}
	}

	.chip.selected {
		background: var(--sw-container-selected);
	}

	.chip:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 1px;
	}

	.chip.cancelled {
		background: color-mix(in oklch, var(--sw-container) 40%, var(--calendar-bg, var(--bg)));
		box-shadow: none;
		outline: 1.5px dashed var(--sw-accent);
		outline-offset: -1.5px;
	}

	.title,
	.short {
		overflow: hidden;
		text-overflow: clip;
		white-space: nowrap;
	}

	.title {
		text-overflow: ellipsis;
	}

	.short {
		display: none;
		letter-spacing: 0.02em;
	}

	/* A phone's week column has room for the short label only, as the cards below. */
	@container (width < 72px) {
		.title {
			display: none;
		}

		.short {
			display: inline;
		}
	}

	.cancelled .title {
		text-decoration: line-through;
	}
</style>
