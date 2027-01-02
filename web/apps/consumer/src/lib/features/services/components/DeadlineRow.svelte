<script lang="ts">
	import IconCalendarCheck from '~icons/ph/calendar-check';
	import IconCaretRight from '~icons/ph/caret-right';
	import IconHourglass from '~icons/ph/hourglass-medium';
	import IconListChecks from '~icons/ph/list-checks';
	import IconReceipt from '~icons/ph/receipt';
	import { formatDate } from '#lib/format/dates.ts';
	import type { Icon } from '#lib/ui/types.ts';
	import { dayAnchor, isoDay } from '../calendar.ts';
	import { deadlineTone, type Deadline, type DeadlineSource } from '../deadlines.ts';
	import { deadlineDetail, deadlineKind, deadlineTitle, deadlineWhen } from '../labels.ts';
	import { deadlineHref } from '../links.ts';
	import Pieces from '#lib/ui/Pieces.svelte';

	interface Props {
		item: Deadline;
		/** Another deadline of the same day sits above: the date isn't repeated. */
		continued?: boolean;
		/** Where the rail starts and ends. */
		first?: boolean;
		last?: boolean;
		/** Tighter, for previews. */
		dense?: boolean;
		/** The day's first row takes the day's id, so the calendar can jump to it. */
		anchor?: boolean;
	}

	let {
		item,
		continued = false,
		first = false,
		last = false,
		dense = false,
		anchor = false
	}: Props = $props();

	const icons: Record<DeadlineSource, Icon> = {
		result: IconListChecks,
		fee: IconReceipt,
		exam: IconCalendarCheck,
		booking: IconHourglass
	};

	const Glyph = $derived(icons[item.source]);
	const tone = $derived(deadlineTone(item));
	const month = $derived(formatDate(item.date, 'month').replace('.', ''));
	const iso = $derived(isoDay(item.date));
	const detail = $derived(deadlineDetail(item));
</script>

<li class={['row', tone, { continued, first, last, dense }]}>
	<!-- The numerals are for the eye: the link names the full date, heard in any list of links. -->
	<span class="date" aria-hidden="true">
		{#if !continued}
			<span class="day">{String(item.date.getDate()).padStart(2, '0')}</span>
			<span class="month">{month}</span>
		{/if}
	</span>
	<span class="rail" aria-hidden="true"><span class="node"></span></span>
	<a class="card" href={deadlineHref(item)} id={anchor && !continued ? dayAnchor(iso) : undefined}>
		<time class="sr-only" datetime={iso}>{formatDate(item.date, 'full')}</time>
		<span class="kicker">
			<span class="kicker-lead">
				<span class="kind"><Glyph aria-hidden="true" />{deadlineKind(item)}</span>
				<span class="when"><span class="sep" aria-hidden="true">·</span>{deadlineWhen(item)}</span>
			</span>
			{#if item.career?.tag}
				<span class="career" translate="no">{item.career.tag}</span>
			{/if}
		</span>
		<span class="title" translate={item.title === null ? undefined : 'no'}
			>{deadlineTitle(item)}</span
		>
		{#if detail}
			<span class="detail"><Pieces parts={detail} /></span>
		{/if}
		<span class="chevron" aria-hidden="true"><IconCaretRight /></span>
	</a>
</li>

<style>
	/* The card goes under the date where the room beside it, less its padding, holds no long word: 8.5 em,
	   at the size the text is drawn. There the rail has no width, and shows nothing. */
	.row {
		--date-w: 52px;
		--rail-w: 24px;
		--gap: 10px;
		--need: calc(136px * var(--text-scale, 1) + 48px);
		--beside: calc(100% - var(--date-w) - var(--rail-w) - 2 * var(--gap));
		--rail: min(var(--rail-w), max(0px, (var(--beside) - var(--need) + 0.2px) * 9999));
		--node: var(--border-strong);
		--ink: var(--text-muted);
		display: flex;
		flex-wrap: wrap;
		gap: 4px var(--gap);
		padding-block-end: 10px;
	}

	.warning {
		--node: var(--warning-graphic);
		--ink: var(--warning);
	}

	.danger {
		--node: var(--danger);
		--ink: var(--danger);
	}

	.date {
		flex: none;
		inline-size: var(--date-w);
		display: grid;
		align-content: start;
		justify-items: center;
		padding-block-start: 12px;
		line-height: 1;
	}

	.day {
		font: 600 1.75rem / 1 var(--font-ui);
		letter-spacing: -0.02em;
		font-variant-numeric: lining-nums tabular-nums;
	}

	.month {
		margin-block-start: 4px;
		color: var(--text-muted);
		font: var(--type-overline);
		font-size: 0.6875rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.rail {
		flex: none;
		inline-size: var(--rail);
		position: relative;
		/* Room for the node's halo, 4 px out of a rail as wide as the node; none once the rail has no width. */
		clip-path: inset(-20px -25%);
	}

	/* The rail runs through every row of a section, from the first node to the last. */
	.rail::before {
		content: '';
		position: absolute;
		inset-block: 0 -10px;
		inset-inline-start: calc(50% - 1.5px);
		inline-size: 3px;
		border-radius: 2px;
		background: var(--hairline-strong);
	}

	.first .rail::before {
		inset-block-start: 22px;
	}

	.last .rail::before {
		inset-block-end: auto;
		block-size: 22px;
	}

	.first.last .rail::before {
		display: none;
	}

	.node {
		position: absolute;
		inset-block-start: 14px;
		inset-inline: 0;
		margin-inline: auto;
		inline-size: 18px;
		block-size: 18px;
		border-radius: 50%;
		background: var(--bg);
		box-shadow:
			inset 0 0 0 4px var(--node),
			0 0 0 4px color-mix(in oklch, var(--node) 16%, transparent);
	}

	.continued .node {
		inline-size: 10px;
		block-size: 10px;
		inset-block-start: 18px;
		box-shadow: inset 0 0 0 3px var(--node);
	}

	.card {
		flex: 1 1 min(100%, max(var(--need) - 0.2px, (var(--need) - var(--beside) - 0.2px) * 9999));
		min-inline-size: 0;
		position: relative;
		display: grid;
		gap: 4px;
		padding: 13px calc(40px + 18px * (var(--icon-scale) - 1)) 14px 16px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1), var(--inner-light);
		color: var(--text);
		text-decoration: none;
		touch-action: manipulation;
		transition:
			transform var(--dur-spring) var(--spring-pop),
			background-color var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.card:hover {
			background-image: linear-gradient(var(--state-hover), var(--state-hover));
			transition-duration: var(--dur-spring), 0s;
		}

		.card:hover .chevron {
			transform: translateX(2px);
			color: var(--text-muted);
		}
	}

	.card:active {
		background-image: linear-gradient(var(--state-press), var(--state-press));
		transform: scale(0.99);
		transition-duration: var(--dur-instant);
	}

	.kicker {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 2px 10px;
		min-inline-size: 0;
		color: var(--ink);
		font: 700 0.6875rem / 1.3 var(--font-ui);
		letter-spacing: 0.07em;
		text-transform: uppercase;
	}

	/* The dot stands in the space before the time left. Where that begins a line, the space lies
	   outside the lead, which shows nothing there: no line begins or ends with a dot. */
	.kicker-lead {
		--space: calc(1ch + 8px);
		display: inline-flex;
		align-items: center;
		row-gap: 2px;
		min-inline-size: 0;
		margin-inline-start: calc(-1 * var(--space));
		clip-path: inset(0 0 0 var(--space));
		white-space: nowrap;
	}

	.kicker-lead :global(svg) {
		flex-shrink: 0;
		inline-size: 14px;
		block-size: 14px;
	}

	.kind,
	.when {
		flex-shrink: 0;
		margin-inline-start: var(--space);
	}

	.kind {
		display: inline-flex;
		align-items: center;
		gap: 7px;
	}

	.when {
		position: relative;
	}

	.sep {
		position: absolute;
		inset-inline-start: calc(-1 * var(--space));
		inline-size: var(--space);
		text-align: center;
	}

	.career {
		min-inline-size: 0;
		max-inline-size: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text-muted);
		font-weight: 600;
		letter-spacing: 0.01em;
		text-transform: none;
	}

	.title {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
		text-wrap: pretty;
	}

	.detail {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		font-variant-numeric: tabular-nums;
	}

	.chevron {
		position: absolute;
		inset-block: 0;
		inset-inline-end: 14px;
		display: flex;
		align-items: center;
		color: var(--icon-subtle);
		transition:
			transform var(--dur-spring) var(--spring-pop),
			color var(--dur-fast) var(--ease-out);
	}

	.chevron :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	.dense {
		--date-w: 40px;
		--rail-w: 18px;
		--gap: 8px;
		padding-block-end: 8px;
	}

	.dense .rail::before {
		inset-block-end: -8px;
	}

	.dense .date {
		padding-block-start: 10px;
	}

	.continued .date {
		padding-block-start: 0;
	}

	.dense .day {
		font-size: 1.5rem;
	}

	.dense .node {
		inset-block-start: 12px;
		inline-size: 14px;
		block-size: 14px;
		box-shadow:
			inset 0 0 0 3.5px var(--node),
			0 0 0 3px color-mix(in oklch, var(--node) 16%, transparent);
	}

	.dense .card {
		gap: 2px;
		padding: 10px calc(36px + 18px * (var(--icon-scale) - 1)) 11px 14px;
		border-radius: var(--r-md);
	}

	.dense .title {
		font: var(--type-row-title);
	}

	@container (width < 360px) {
		.row {
			--date-w: 40px;
			--rail-w: 18px;
			--gap: 8px;
		}

		.day {
			font-size: 1.625rem;
		}

		.card {
			padding-inline: 14px calc(34px + 18px * (var(--icon-scale) - 1));
		}

		/* "Appello · Entro 2 giorni" is as wide as what a phone of 320 px leaves it. */
		.kicker-lead {
			flex-wrap: wrap;
			white-space: normal;
		}

		.when {
			flex-shrink: 1;
		}
	}

	@supports not (container-type: inline-size) {
		@media (width < 392px) {
			.kicker-lead {
				flex-wrap: wrap;
				white-space: normal;
			}

			.when {
				flex-shrink: 1;
			}
		}
	}

	/* The date keeps to its column, and the reason for the deadline wraps. */
	:global(html[data-large-text]) .day {
		font-size: min(1.75rem, 36px);
	}

	:global(html[data-large-text]) .dense .day {
		font-size: min(1.5rem, 28px);
	}

	:global(html[data-large-text]) .month {
		font-size: min(0.6875rem, 17px);
		letter-spacing: 0.04em;
	}

	:global(html[data-large-text]) .when {
		flex-shrink: 1;
	}

	:global(html[data-large-text]) .kicker {
		letter-spacing: 0.02em;
	}

	:global(html[data-large-text]) .title,
	:global(html[data-large-text]) .detail {
		display: block;
	}

	:global(html[data-large-text]) .kicker-lead {
		flex-wrap: wrap;
		white-space: normal;
	}

	/* A phone's card has two short lines for "Laboratorio di Programmazione Web": it takes a third. */
	@media (width < 600px) {
		.title {
			display: block;
			-webkit-line-clamp: none;
			line-clamp: none;
		}
	}

	@media (width < 390px) {
		.detail {
			display: block;
			-webkit-line-clamp: none;
			line-clamp: none;
		}
	}

	/*
	 * A phone's page zoomed to 200% (195 px on an iPhone): beside the date and the line two letters of
	 * the deadline were left, and below 310 px "Appello · Entro 2 giorni" ran out of the card. The date
	 * stands above its card, which takes the whole width and says all it has to. Asked of the window:
	 * Safari 15 and Chrome 91 know no container queries, and a narrow one is not applied there
	 * (legacyStyles.ts).
	 */
	@media (width < 310px) {
		.row {
			display: block;
		}

		.date,
		.dense .date {
			inline-size: auto;
			display: flex;
			align-items: baseline;
			gap: 6px;
			padding: 0 4px 6px;
		}

		.continued .date,
		.rail,
		.chevron {
			display: none;
		}

		.month {
			margin-block-start: 0;
		}

		.card,
		.dense .card {
			padding-inline: 14px;
		}

		.title,
		.detail {
			display: block;
		}

		.kicker-lead {
			flex-wrap: wrap;
			white-space: normal;
		}

		.when {
			flex-shrink: 1;
		}

		.career {
			white-space: normal;
		}
	}
</style>
