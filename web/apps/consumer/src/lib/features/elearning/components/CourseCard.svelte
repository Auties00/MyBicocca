<script lang="ts">
	import IconStar from '~icons/ph/star';
	import IconStarFill from '~icons/ph/star-fill';
	import IconClipboardText from '~icons/ph/clipboard-text';
	import IconExam from '~icons/ph/exam';
	import IconBooks from '~icons/ph/books';
	import Pieces from '#lib/ui/Pieces.svelte';
	import { calendarDays } from '#lib/format/dates.ts';
	import { dueLabel, dueTone, type DueTone } from '#lib/format/due.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { courseSlot } from '#lib/ui/courseSlot.ts';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { activeEditions } from '../choices.svelte.ts';
	import { periodLabel, plainCode } from '../courseCode.ts';
	import type { CourseGroup, EnrolledCourse } from '../courses.ts';
	import type { CourseDeadline } from '../deadlines.ts';
	import { courseHref, deadlineHref } from '../links.ts';

	interface Props {
		group: CourseGroup;
		/** The deadlines of each course, by course id, already pruned to the recent ones. */
		deadlines: ReadonlyMap<number, CourseDeadline[]>;
		starred: boolean;
		onstar: (group: CourseGroup, starred: boolean) => void;
		now: Date;
		/** The heading level of the course title, under its section's. */
		level?: 2 | 3;
		/** Just enrolled in and brought into view: marked for a moment. */
		revealed?: boolean;
	}

	let { group, deadlines, starred, onstar, now, level = 3, revealed = false }: Props = $props();

	const MAX_DEADLINES = 3;
	const id = $props.id();

	const active = $derived(
		group.editions.find((edition) => edition.id === activeEditions.get(group.key)) ??
			group.editions[0]
	);
	const activeIndex = $derived(group.editions.indexOf(active));
	/* Set by a click on the star: the pop plays when starring, not whenever a starred card mounts. */
	let toggled = $state(false);
	const due = $derived(deadlines.get(active.id) ?? []);
	const shown = $derived(due.slice(0, MAX_DEADLINES));
	const extra = $derived(due.length - shown.length);
	const tabbed = $derived(group.editions.length > 1);

	/*
	 * Every tab names its academic year, as on Android; two editions of one year (another
	 * programme's) are told apart by their code too.
	 */
	const tabLabels = $derived.by(() => {
		const periods = group.editions.map(
			(edition) => periodLabel(edition.code) ?? m.elearning_period_none()
		);
		return new Map(
			group.editions.map((edition, index) => [
				edition.id,
				periods.indexOf(periods[index]) === periods.lastIndexOf(periods[index])
					? periods[index]
					: `${periods[index]} · ${plainCode(edition)}`
			])
		);
	});

	function select(edition: EnrolledCourse) {
		activeEditions.set(group.key, edition.id);
	}

	/* Arrow keys move between the edition tabs, as in any tab list. */
	function tabKey(event: KeyboardEvent, index: number) {
		const last = group.editions.length - 1;
		const next =
			event.key === 'ArrowRight'
				? index === last
					? 0
					: index + 1
				: event.key === 'ArrowLeft'
					? index === 0
						? last
						: index - 1
					: event.key === 'Home'
						? 0
						: event.key === 'End'
							? last
							: -1;
		if (next < 0) return;
		event.preventDefault();
		select(group.editions[next]);
		document.getElementById(`${id}-tab-${next}`)?.focus();
	}

	function dueOf(deadline: CourseDeadline): { text: string; tone: DueTone } {
		const days = calendarDays(now, new Date(deadline.dueAt));
		return { text: dueLabel(days), tone: dueTone(days) };
	}
</script>

<!--
	A card of the page's surfaces, as Services' groups are: the course's hue only marks it, in the
	chip by its name. It spans three rows of the list's grid (name, editions, deadlines) and shares
	them with its neighbours, so a row of cards lines up.
-->
<article
	class={['card', { revealed }]}
	data-course={courseSlot(active.id)}
	aria-labelledby="{id}-title"
>
	<div class="head">
		<span class="mark" aria-hidden="true"><IconBooks /></span>
		<div class="titles">
			<svelte:element this={`h${level}`} class="title" id="{id}-title">
				<a class="link" href={courseHref(active.id)}>{active.fullName}</a>
			</svelte:element>
			<p class="meta">
				{#snippet code()}<span class="code" translate="no">{plainCode(active)}</span>{/snippet}
				<Pieces
					parts={tabbed ? [{ text: code }] : [tabLabels.get(active.id) ?? '', { text: code }]}
				/>
			</p>
		</div>
		<button
			type="button"
			class={['star', { starred, toggled }]}
			aria-pressed={starred}
			aria-label={starred ? m.elearning_remove_favorite() : m.elearning_add_favorite()}
			{@attach tooltip(starred ? m.elearning_remove_favorite() : m.elearning_add_favorite())}
			onclick={() => {
				toggled = true;
				onstar(group, !starred);
			}}
		>
			{#if starred}<IconStarFill aria-hidden="true" />{:else}<IconStar aria-hidden="true" />{/if}
		</button>
	</div>

	<div class={['middle', { tabbed }]}>
		{#if tabbed}
			<!-- Each academic year the course was taken in is an edition of its own. -->
			<div
				class="editions"
				role="tablist"
				aria-label={m.elearning_editions_label({ name: active.fullName })}
			>
				{#each group.editions as edition, index (edition.id)}
					<button
						type="button"
						id="{id}-tab-{index}"
						class={['edition', { active: edition.id === active.id }]}
						role="tab"
						aria-selected={edition.id === active.id}
						aria-controls={shown.length > 0 ? `${id}-panel` : undefined}
						tabindex={edition.id === active.id ? 0 : -1}
						onclick={() => select(edition)}
						onkeydown={(event) => tabKey(event, index)}
					>
						{tabLabels.get(edition.id)}
					</button>
				{/each}
			</div>
		{/if}
	</div>

	<div
		class="body"
		id="{id}-panel"
		role={tabbed && shown.length > 0 ? 'tabpanel' : undefined}
		aria-labelledby={tabbed && shown.length > 0 ? `${id}-tab-${activeIndex}` : undefined}
	>
		{#if shown.length > 0}
			<ul class="deadlines" aria-label={m.elearning_deadlines_label({ name: active.fullName })}>
				{#each shown as deadline (deadline.eventId)}
					{@const label = dueOf(deadline)}
					<li>
						<a class="deadline" href={deadlineHref(deadline)}>
							<span
								class="kind"
								title={deadline.kind === 'assign'
									? m.elearning_deadline_assign()
									: m.elearning_deadline_quiz()}
							>
								{#if deadline.kind === 'assign'}
									<IconClipboardText aria-hidden="true" />
								{:else}
									<IconExam aria-hidden="true" />
								{/if}
								<span class="sr-only">
									{deadline.kind === 'assign'
										? m.elearning_deadline_assign()
										: m.elearning_deadline_quiz()}:
								</span>
							</span>
							<span class="name">{deadline.title}</span>
							<span class={['due', label.tone]}>{label.text}</span>
						</a>
					</li>
				{/each}
				{#if extra > 0}
					<li class="extra">{m.elearning_deadline_extra({ count: extra })}</li>
				{/if}
			</ul>
		{/if}
	</div>
</article>

<style>
	.card {
		position: relative;
		display: grid;
		grid-row: span 3;
		grid-template-rows: subgrid;
		row-gap: 0;
		min-inline-size: 0;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--inner-light);
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.card:has(.link:hover) {
			background: var(--surface-hover);
			transition-duration: 0s;
		}
	}

	.card:has(.link:focus-visible) {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	/* Chrome before 105 and Firefox before 121 have no :has(): the ring on the link's layer over the card. */
	@supports not selector(:has(*)) {
		.link:focus-visible::after {
			border-radius: var(--r-lg);
			outline: 2px solid var(--focus);
			outline-offset: 2px;
		}
	}

	/* The mark of a course just enrolled in: a ring that glows twice and fades. */
	.card::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: 1;
		border-radius: inherit;
		box-shadow: inset 0 0 0 2px var(--course-bar);
		opacity: 0;
		pointer-events: none;
	}

	.revealed::before {
		animation: reveal 2.4s var(--ease-in-out) 300ms both;
	}

	@keyframes reveal {
		20%,
		60% {
			opacity: 1;
		}
		40% {
			opacity: 0.35;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.revealed::before {
			animation: reveal-still 2.4s steps(1, end) 300ms both;
		}
	}

	@keyframes reveal-still {
		from {
			opacity: 1;
		}
		to {
			opacity: 0;
		}
	}

	.head {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: start;
		gap: 12px;
		padding: 16px 10px 10px 16px;
	}

	.mark {
		display: grid;
		place-items: center;
		inline-size: 36px;
		block-size: 36px;
		border-radius: var(--r-md);
		background: var(--course-container);
		color: var(--course-ink);
	}

	.mark :global(svg) {
		inline-size: var(--icon);
		block-size: var(--icon);
	}

	/* Never wider than its place: a word longer than the line breaks, a long code ends in an ellipsis. */
	.titles {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 2px;
		min-inline-size: 0;
	}

	.title {
		font: var(--type-row-title);
		text-wrap: balance;
	}

	/*
	 * Clamped itself, not inside a clamped heading: there the lines cut off were still the link's,
	 * laid out below the card and over the next one, where a press on them reached that card.
	 */
	.link {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		color: var(--text);
		text-decoration: none;
		outline: none;
	}

	/* The whole card opens the course; the star, the editions and the deadlines sit above it. */
	.link::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
	}

	.meta {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.code {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-variant-numeric: tabular-nums slashed-zero;
	}

	.star {
		position: relative;
		z-index: 2;
		display: grid;
		place-items: center;
		inline-size: 36px;
		block-size: 36px;
		margin-block-start: -2px;
		/* Reached by keyboard it comes to stand over the page's round button, never under it. */
		scroll-margin-block-end: max(0px, var(--fab-top, 0px) + 8px - var(--tabbar-h, 0px));
		border-radius: var(--r-pill);
		color: var(--icon-subtle);
		cursor: pointer;
		touch-action: manipulation;
		transition:
			transform var(--dur-spring) var(--spring-pop),
			background-color var(--dur-fast) var(--ease-out);
	}

	.star :global(svg) {
		inline-size: 20px;
		block-size: 20px;
	}

	.star.starred {
		color: var(--gold);
	}

	.star.starred.toggled :global(svg) {
		animation: pop var(--dur-spring) var(--spring-pop);
	}

	@media (hover: hover) {
		.star:hover {
			background: var(--state-hover);
			transition-duration: var(--dur-spring), 0s;
		}
	}

	.star:active {
		transform: scale(0.88);
		transition-duration: var(--dur-instant), 0s;
	}

	/* Without editions, only what brings the card's foot to the 16 px of its other sides. */
	.middle {
		min-inline-size: 0;
		padding: 0 16px 6px;
	}

	.middle.tabbed {
		padding-block-end: 14px;
	}

	.editions {
		position: relative;
		z-index: 2;
		display: flex;
		gap: 4px;
		overflow-x: auto;
		scrollbar-width: none;
	}

	.edition {
		flex: none;
		padding: 4px 10px;
		border-radius: var(--r-pill);
		color: var(--text-muted);
		font: var(--type-label);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		cursor: pointer;
		touch-action: manipulation;
		box-shadow: inset 0 0 0 1px var(--hairline-strong);
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	.edition.active {
		background: var(--course-container);
		color: var(--course-ink);
		box-shadow: none;
	}

	@media (hover: hover) {
		.edition:not(.active):hover {
			background: var(--state-hover);
		}
	}

	.edition:focus-visible {
		outline-offset: 2px;
	}

	.body {
		min-inline-size: 0;
		container-type: inline-size;
	}

	.deadlines {
		position: relative;
		z-index: 2;
		display: grid;
		margin: 0;
		padding: 4px 6px 6px;
		border-block-start: 1px solid var(--hairline);
		list-style: none;
	}

	/* The head's columns: the icon under the course's, the name under its name. */
	.deadline {
		display: grid;
		grid-template-columns: 36px minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
		min-block-size: 40px;
		padding: 6px 10px;
		border-radius: var(--r-sm);
		color: var(--text);
		font: var(--type-ui);
		text-decoration: none;
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.deadline:hover {
			background: var(--state-hover);
			transition-duration: 0s;
		}
	}

	.deadline:focus-visible {
		outline-offset: -2px;
	}

	.kind {
		display: grid;
		place-items: center;
		color: var(--course-ink);
	}

	.kind :global(svg) {
		inline-size: var(--icon-sm);
		block-size: var(--icon-sm);
	}

	.name {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		text-wrap: pretty;
	}

	.due {
		font: var(--type-meta);
		white-space: nowrap;
	}

	.due.danger {
		color: var(--danger);
		font-weight: 600;
	}

	.due.warning {
		color: var(--warning);
		font-weight: 600;
	}

	.due.muted {
		color: var(--text-muted);
	}

	.extra {
		padding: 4px 10px 2px 58px;
		color: var(--text-muted);
		font: var(--type-label);
	}

	/* A narrow card puts the due label under the title rather than squeezing both onto a line. */
	@container (width < 340px) {
		.deadline {
			grid-template-columns: 36px minmax(0, 1fr);
			row-gap: 0;
		}

		.kind {
			grid-row: span 2;
		}

		.due {
			grid-column: 2;
		}
	}

	@keyframes pop {
		from {
			transform: scale(0.4);
		}
	}

	/* Nothing is cut short. */
	:global(html[data-large-text]) .link,
	:global(html[data-large-text]) .name {
		display: block;
		-webkit-line-clamp: none;
		line-clamp: none;
	}

	:global(html[data-large-text]) .code {
		white-space: normal;
	}

	/* A phone's card has no room for the due label beside a larger title: it goes under it. */
	@container (width < 430px) {
		:global(html[data-large-text]) .deadline {
			grid-template-columns: 36px minmax(0, 1fr);
			row-gap: 0;
		}

		:global(html[data-large-text]) .kind {
			grid-row: span 2;
		}

		:global(html[data-large-text]) .due {
			grid-column: 2;
		}
	}

	/* The same on a phone less than 390 px wide. */
	@media (width < 390px) {
		.link,
		.name {
			display: block;
			-webkit-line-clamp: none;
			line-clamp: none;
		}

		.code {
			white-space: normal;
			overflow-wrap: anywhere;
		}
	}

	/* On a zoomed page the name has a line of its own: between mark and star it stood a letter to a line. */
	@media (width < 320px) {
		.titles {
			grid-area: 2 / 1 / 3 / -1;
		}

		.star {
			grid-column: 3;
		}
	}

	/* 130 px, a page zoomed to 300%: when it is due stays in the card. */
	@media (width < 160px) {
		.due {
			white-space: normal;
		}
	}
</style>
