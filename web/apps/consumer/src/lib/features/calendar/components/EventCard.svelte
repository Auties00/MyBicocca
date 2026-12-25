<script lang="ts">
	import IconProhibit from '~icons/ph/prohibit-bold';
	import { m } from '#lib/paraglide/messages.js';
	import { clockTime, displayTitle, kindLabel, timeRange } from '../format.ts';
	import { ICON_PADDING, type Density } from '../layout.ts';
	import { cardFonts, textWidth } from '../measure.ts';
	import { compactLabel, locationLine, type CalendarEvent } from '../model.ts';
	import { eventSwatch, type CalendarColors } from '../palette.ts';

	interface Props {
		event: CalendarEvent;
		density: Density;
		inProgress: boolean;
		/** The open event: it anchors the popover and stays highlighted. */
		selected: boolean;
		colors?: CalendarColors;
		/** Width in px, which decides what a one-line card has room for. */
		widthPx: number;
		/** Height in px: a tall icon card adds the place, when it fits whole. */
		heightPx: number;
		/** Position in the day column, as CSS lengths. */
		top: string;
		height: string;
		left: string;
		width: string;
		/** Layered over another overlapping card in a narrow mobile week column. */
		stacked?: boolean;
		/** Covered but for a strip at its top, by a card or "+N" over it: its first line alone. */
		strip?: boolean;
		/**
		 * Of a stack that shows a "+N": pressing it lists the stack (`onopen` does), and its name says
		 * so: its place in the list and the list's size.
		 */
		group?: { position: number; count: number };
		zIndex?: number;
		onopen: (event: CalendarEvent, card: HTMLElement) => void;
	}

	let {
		event,
		density,
		inProgress,
		selected,
		colors,
		widthPx,
		heightPx,
		top,
		height,
		left,
		width,
		stacked = false,
		strip = false,
		group,
		zIndex,
		onopen
	}: Props = $props();

	const swatch = $derived(eventSwatch(event, inProgress, colors));
	const place = $derived(locationLine(event));
	const time = $derived(timeRange(event));
	const title = $derived(displayTitle(event));
	const iconPlace = $derived(
		density === 'icon' &&
			heightPx >= 56 &&
			place !== '' &&
			textWidth(place, cardFonts.small) <= widthPx - ICON_PADDING
	);
	/* One line: the time and the title where there is room, else Android's label and place. */
	const line = $derived(
		strip
			? widthPx >= 70
				? title
				: compactLabel(event)
			: widthPx >= 70
				? `${clockTime(event.start)} · ${title}`
				: `${compactLabel(event)} · ${place || title.slice(0, 8)}`
	);
	const name = $derived(
		[
			event.cancelled ? m.calendar_detail_cancelled() : null,
			title,
			kindLabel(event),
			time,
			place,
			inProgress ? m.calendar_in_progress() : null
		]
			.filter(Boolean)
			.join(', ')
	);
	const label = $derived(
		group
			? m.calendar_stack_member_label({ name, position: group.position, count: group.count })
			: name
	);
</script>

<button
	type="button"
	class={[
		'card',
		'calendar-swatch',
		`d-${density}`,
		{ cancelled: event.cancelled, selected, stacked, strip }
	]}
	style:--sw-h={swatch.hue}
	style:--sw-c={swatch.chroma}
	style:top
	style:height
	style:left
	style:width
	style:z-index={zIndex}
	style:anchor-name={selected ? '--calendar-event' : undefined}
	data-event={event.id}
	aria-haspopup={group ? 'dialog' : undefined}
	onclick={(e) => onopen(event, e.currentTarget)}
>
	<span class="sr-only">{label}</span>
	{#if density === 'dot'}
		<span class="dot" aria-hidden="true"></span>
	{:else if density === 'mini'}
		<span class="line" lang="it" aria-hidden="true">{line}</span>
	{:else if density === 'label' || density === 'icon'}
		<span class="lead" aria-hidden="true">
			<span class="short">{compactLabel(event)}</span>
			{#if density === 'icon'}<span class="start">{clockTime(event.start)}</span>{/if}
			{#if iconPlace}<span class="start">{place}</span>{/if}
		</span>
	{:else if density === 'compact'}
		<span class="lead" aria-hidden="true">
			<span class="time">{time}</span>
			<span class="title one" lang="it">{title}</span>
		</span>
	{:else}
		<span class="lead" aria-hidden="true">
			<span class="time">{time}</span>
			<span class="title" lang="it">{title}</span>
			<span class="kind">{kindLabel(event)}</span>
			{#if place}<span class="veil"></span>{/if}
		</span>
		{#if place}<span class="place" aria-hidden="true">{place}</span>{/if}
	{/if}
	{#if event.cancelled && (density === 'full' || density === 'tight' || density === 'compact')}
		<span class="flag" aria-hidden="true">
			<IconProhibit />
			<!-- The word where the card is wide enough to keep it clear of the time. -->
			{#if widthPx >= 200}{m.calendar_cancelled_flag()}{/if}
		</span>
	{/if}
</button>

<style>
	.card {
		position: absolute;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		min-inline-size: 6px;
		min-block-size: 8px;
		overflow: clip;
		z-index: 1;
		padding: 6px 6px 6px 10px;
		border-radius: 6px;
		background: var(--sw-container);
		color: var(--sw-ink);
		text-align: start;
		box-shadow: inset 3px 0 0 var(--sw-accent);
		cursor: pointer;
		touch-action: pan-y;
		transition:
			background-color var(--dur-fast) var(--ease-out),
			box-shadow var(--dur-fast) var(--ease-out),
			transform var(--dur-spring) var(--spring-pop);
	}

	/* Safari 15: `hidden`, its fallback for `clip` (legacyStyles.ts), would make the card a scroller, and
	   its sticky lead would stand the day heads' height below the card's top, not below the heads. */
	@supports not (overflow: clip) {
		.card {
			overflow: visible;
			contain: paint;
		}
	}

	.d-full,
	.d-tight {
		padding: 8px 10px 8px 13px;
		border-radius: 8px;
	}

	@media (hover: hover) {
		.card:hover {
			background: var(--sw-container-hover);
			transition-duration: 0s;
		}
	}

	.card:active {
		transform: scale(0.992);
		transition-duration: var(--dur-instant);
	}

	.card:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 1px;
		z-index: 30;
	}

	/* No ring: it would be clipped by the card's rounded corner. The fill changes instead. */
	.card.selected {
		z-index: 25;
		background: var(--sw-container-selected);
	}

	/*
	 * A strip shows the event's name alone, on one line: the title where the card prints one, the
	 * short label where it is too narrow. Never a line cut by the card over it: the line stays small
	 * enough to fit the strip whole at large text sizes.
	 */
	.strip .time,
	.strip .kind,
	.strip .start,
	.strip .veil,
	.strip .place,
	.strip .flag {
		display: none;
	}

	/* Over `.d-full .title`'s own size, defined below. */
	.card.strip .title {
		display: block;
		overflow: hidden;
		font-size: min(0.75rem, 12px);
		line-height: 1.3;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.card.strip.d-full .title,
	.card.strip.d-tight .title {
		font-weight: 600;
	}

	.strip .short {
		font-size: min(0.625rem, 12px);
	}

	.strip .line {
		font-size: min(0.5625rem, 12px);
	}

	.card.stacked {
		box-shadow:
			inset 3px 0 0 var(--sw-accent),
			-1px -1px 0 var(--calendar-bg, var(--bg)),
			0 2px 8px oklch(0 0 0 / 0.35);
	}

	/*
	 * Cancelled: the fill is mixed into the page's own colour rather than made see-through, so what
	 * sits on it (the sticky lead inherits it) never shows as a darker box; the outline is dashed
	 * and the accent's own colour; the title is struck through; a flag says so where it fits.
	 */
	.cancelled {
		--cancelled-fill: color-mix(in oklch, var(--sw-container) 40%, var(--calendar-bg, var(--bg)));
		background: var(--cancelled-fill);
		box-shadow: none;
		outline: 1.5px dashed var(--sw-accent);
		outline-offset: -1.5px;
	}

	@media (hover: hover) {
		.card.cancelled:hover {
			background: var(--cancelled-fill);
		}
	}

	.cancelled .lead,
	.cancelled .line {
		opacity: 0.8;
	}

	.cancelled .title,
	.cancelled .line {
		text-decoration: line-through;
		text-decoration-thickness: 1.5px;
	}

	.flag {
		position: absolute;
		inset-block-start: 6px;
		inset-inline-end: 6px;
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 3px 6px;
		border-radius: var(--r-pill);
		background: var(--sw-ink);
		color: var(--cancelled-fill);
		font: 700 0.5625rem / 1 var(--font-ui);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		pointer-events: none;
	}

	.flag :global(svg) {
		flex: none;
		inline-size: 10px;
		block-size: 10px;
	}

	/* A card cut by the top of the grid keeps its time and title in view, under the day heads. */
	.lead {
		position: sticky;
		inset-block-start: calc(var(--head-h, 0px) + 6px);
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		align-self: stretch;
		gap: 2px;
		background: inherit;
	}

	/*
	 * Pushed down over the place at the card's foot, the lead covers it whole rather than cutting
	 * its line in half.
	 */
	.d-full .lead,
	.d-tight .lead {
		container-type: scroll-state;
	}

	.veil {
		position: absolute;
		inset-block-start: 100%;
		inset-inline: 0;
		display: none;
		block-size: 2em;
		background: inherit;
	}

	@container scroll-state(stuck: top) {
		.veil {
			display: block;
		}
	}

	.dot {
		position: absolute;
		/* Centred on a short card, near the top of a tall narrow one. */
		inset-block-start: min(50%, 14px);
		inset-inline-start: 6px;
		inline-size: 8px;
		block-size: 8px;
		margin-block-start: -4px;
		border-radius: 50%;
		background: var(--sw-accent);
	}

	.d-dot {
		padding: 0;
	}

	.d-mini {
		justify-content: center;
		padding-inline: 8px 4px;
	}

	.line,
	.title.one,
	.short,
	.start,
	.time,
	.kind,
	.place {
		max-inline-size: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.line {
		font: 600 0.5625rem / 1.2 var(--font-ui);
	}

	.d-icon,
	.d-label {
		padding: 6px 2px 4px 7px;
	}

	.short {
		font: 600 0.625rem / 1.3 var(--font-ui);
		letter-spacing: 0.02em;
	}

	.start {
		font: 500 0.5625rem / 1.3 var(--font-ui);
		font-variant-numeric: tabular-nums;
		opacity: 0.8;
	}

	.time {
		color: var(--sw-ink-muted);
		font: 600 0.625rem / 1.3 var(--font-ui);
		font-variant-numeric: tabular-nums;
	}

	.d-full .time {
		font-size: 0.6875rem;
		letter-spacing: 0.03em;
	}

	/* Course names are Italian whatever the UI language, so they wrap as Italian; the density
	   prints a title only where its longest word fits whole (see cardDensity). */
	.title {
		display: -webkit-box;
		max-inline-size: 100%;
		overflow: hidden;
		font: 500 0.75rem / 1.3 var(--font-ui);
		text-overflow: ellipsis;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow-wrap: normal;
		hyphens: auto;
		hyphenate-limit-chars: 6 3 3;
	}

	.title.one {
		display: block;
	}

	.d-full .title {
		font: 600 0.875rem / 1.3 var(--font-ui);
		letter-spacing: -0.005em;
	}

	.d-tight .title {
		font-weight: 600;
	}

	.kind {
		color: var(--sw-ink-muted);
		font: var(--type-label);
		font-size: 0.6875rem;
	}

	.place {
		margin-block-start: auto;
		color: var(--sw-ink-muted);
		font: 500 0.6875rem / 1.3 var(--font-ui);
	}
</style>
