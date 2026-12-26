<script lang="ts">
	import IconProhibit from '~icons/ph/prohibit-bold';
	import { m } from '#lib/paraglide/messages.js';
	import { clockTime, displayTitle, kindLabel, timeRange } from '../format.ts';
	import { ICON_PADDING, LINE_PADDING, TIGHT_PADDING, TWO_LINES, type Density } from '../layout.ts';
	import {
		cardFonts,
		cardLines,
		drawnRem,
		linesHeight,
		lineStretch,
		stretchFor,
		textWidth
	} from '../measure.ts';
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
	const labelClass = $derived(
		(density === 'icon' || density === 'label') &&
			stretchFor(compactLabel(event), cardFonts.label, widthPx - ICON_PADDING, textWidth)
	);
	/* A full card has room for its time as it is, or it would be a tight one. */
	const timeClass = $derived(
		density === 'icon'
			? stretchFor(clockTime(event.start), cardFonts.small, widthPx - ICON_PADDING)
			: density !== 'full' && stretchFor(time, cardFonts.timeSmall, widthPx - TIGHT_PADDING)
	);
	const placeClass = $derived(
		density === 'icon'
			? stretchFor(place, cardFonts.small, widthPx - ICON_PADDING)
			: density === 'tight' && stretchFor(place, cardFonts.place, widthPx - TIGHT_PADDING)
	);
	const iconPlace = $derived(
		density === 'icon' &&
			heightPx >= 56 &&
			heightPx + 1 >= linesHeight(cardFonts.label, cardFonts.small, cardFonts.small) &&
			place !== '' &&
			placeClass !== undefined
	);
	const drawn = $derived(cardLines(title, widthPx, heightPx, density === 'full'));
	/* One line on a wide card: the time and the title, or the title first where large text leaves
	   it no room beside the time or took the card's second line. */
	const timedTitle = $derived.by(() => {
		const start = clockTime(event.start);
		const room = widthPx - LINE_PADDING;
		const fits = (text: string) => textWidth(text, cardFonts.line) <= room;
		if (heightPx < TWO_LINES && fits(`${start} · ${title.slice(0, 1)}…`))
			return `${start} · ${title}`;
		return fits(`${title} · ${start}`) ? `${title} · ${start}` : title;
	});
	/* One line: the title where there is room, else Android's label and place. */
	const line = $derived(
		strip
			? widthPx >= 70
				? title
				: compactLabel(event)
			: widthPx >= 70
				? timedTitle
				: `${compactLabel(event)} · ${place || title.slice(0, 8)}`
	);
	const lineClass = $derived(density === 'mini' && !strip && lineStretch(line, widthPx, heightPx));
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
	style:--card-h={density === 'mini' ? `${drawnRem(heightPx)}rem` : undefined}
	style:anchor-name={selected ? '--calendar-event' : undefined}
	data-event={event.id}
	aria-haspopup={group ? 'dialog' : undefined}
	onclick={(e) => onopen(event, e.currentTarget)}
>
	<span class="sr-only">{label}</span>
	{#if density === 'dot'}
		<span class="dot" aria-hidden="true"></span>
	{:else if density === 'mini'}
		<span class={['line', lineClass]} lang="it" aria-hidden="true">{line}</span>
	{:else if density === 'label' || density === 'icon'}
		<span class="lead" aria-hidden="true">
			<span class={['short', labelClass]}>{compactLabel(event)}</span>
			{#if density === 'icon'}
				<span class={['start', timeClass]}>{clockTime(event.start)}</span>
			{/if}
			{#if iconPlace}<span class={['start', placeClass]}>{place}</span>{/if}
		</span>
	{:else if density === 'compact' || density === 'low'}
		<span class="lead" aria-hidden="true">
			<span class={['time', timeClass]}>{time}</span>
			<span class={['title', density === 'low' ? 'words' : 'one']} lang="it">{title}</span>
		</span>
	{:else}
		<span class="lead" aria-hidden="true">
			<span class={['time', timeClass]}>{time}</span>
			<span class={['title', { words: drawn.oneLine }]} lang="it">{title}</span>
			{#if drawn.kind}<span class="kind">{kindLabel(event)}</span>{/if}
			{#if place && drawn.place}<span class="veil"></span>{/if}
		</span>
		{#if place && drawn.place}
			<span class={['place', placeClass]} aria-hidden="true">{place}</span>
		{/if}
	{/if}
	{#if event.cancelled && ['full', 'tight', 'compact', 'low'].includes(density)}
		<span class="flag" aria-hidden="true">
			<IconProhibit />
			<!-- The word where the card is wide enough to keep it clear of the time. -->
			{#if widthPx >= 200}{m.calendar_cancelled_flag()}{/if}
		</span>
	{/if}
</button>

<style>
	.card {
		/* No text under 11px at the design's size. Enlarged, it grows from its own size, so that a card
		   keeps the lines it had room for. */
		--type-least: min(0.6875rem, 11px);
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
		touch-action: var(--touch-swipe);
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

	.d-tight {
		padding-inline-end: 8px;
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
		font-size: min(0.6875rem, 12px);
	}

	.strip .line {
		font-size: min(0.6875rem, 12px);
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
		--icon-scale: 1;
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
		font: 700 max(0.5625rem, var(--type-least)) / 1 var(--font-ui);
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
		padding: 0 4px 0 8px;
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
		font: 600 max(0.5625rem, var(--type-least)) / 1.2 var(--font-ui);
	}

	/* As large as the card holds: its line is never cut. */
	.d-mini:not(.strip) .line {
		font-size: min(max(0.5625rem, var(--type-least)), var(--card-h) / 1.2);
	}

	.d-low {
		padding-block: 2px;
	}

	.d-low:not(.strip) {
		justify-content: center;
	}

	.d-low .lead {
		gap: 1px;
	}

	.d-icon,
	.d-label {
		padding: 6px 2px 4px 6px;
	}

	.short {
		font: 600 max(0.625rem, var(--type-least)) / 1.3 var(--font-ui);
	}

	.start {
		font: 500 max(0.5625rem, var(--type-least)) / 1.3 var(--font-ui);
		font-variant-numeric: tabular-nums;
		opacity: 0.8;
	}

	.time {
		color: var(--sw-ink-muted);
		font: 600 max(0.625rem, var(--type-least)) / 1.3 var(--font-ui);
		font-variant-numeric: tabular-nums;
	}

	.d-full .time {
		font-size: 0.6875rem;
		letter-spacing: 0.03em;
	}

	/* A line a little too wide for its card (see Stretch). */
	.card .semi-condensed {
		font-stretch: 87.5%;
	}

	.card .condensed {
		font-stretch: 75%;
		letter-spacing: -0.02em;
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

	.title.one,
	.title.words {
		display: block;
	}

	/* Its first line, which ends with a whole word: dots would take the room of its last letters. */
	.title.words {
		max-block-size: 1.3em;
		hyphens: manual;
	}

	.d-full .title {
		font: 600 0.875rem / 1.3 var(--font-ui);
		letter-spacing: -0.005em;
	}

	.d-tight .title,
	.d-low .title {
		font-weight: 600;
	}

	.d-low:not(.strip) .time,
	.d-low:not(.strip) .title {
		max-block-size: 1.2em;
		line-height: 1.2;
	}

	.kind {
		color: var(--sw-ink-muted);
		font: var(--type-label);
		font-size: 0.6875rem;
	}

	.d-tight .place {
		font-variant-numeric: tabular-nums;
	}

	.place {
		flex: none;
		margin-block-start: auto;
		color: var(--sw-ink-muted);
		font: 500 0.6875rem / 1.3 var(--font-ui);
	}
</style>
