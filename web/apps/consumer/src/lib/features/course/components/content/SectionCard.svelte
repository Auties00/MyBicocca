<script lang="ts">
	import IconCaretDown from '~icons/ph/caret-down';
	import IconInfo from '~icons/ph/info';
	import { formatNumber } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { CountKind, OutlineSection } from '../../content.ts';
	import type { ProgressMap } from '../../video/progress.ts';
	import TeacherHtml from '../TeacherHtml.svelte';
	import Pieces from '#lib/ui/Pieces.svelte';
	import Blocks from './Blocks.svelte';

	interface Props {
		card: OutlineSection;
		open: boolean;
		courseId: number;
		language: string;
		progress: ProgressMap;
		lastSeen: number | undefined;
		now: Date;
		/** Done of tracked activities, when the section tracks any. */
		completion: { done: number; tracked: number } | undefined;
		/** Rendered only once near the screen: for sections far down a long course. */
		deferred?: boolean;
	}

	let {
		card,
		open = $bindable(),
		courseId,
		language,
		progress,
		lastSeen,
		now,
		completion,
		deferred = false
	}: Props = $props();

	const counts: Record<CountKind, (inputs: { count: number }) => string> = {
		video: m.course_count_video,
		pdf: m.course_count_pdf,
		file: m.course_count_file,
		quiz: m.course_count_quiz,
		assign: m.course_count_assign,
		forum: m.course_count_forum,
		link: m.course_count_link,
		folder: m.course_count_folder,
		page: m.course_count_page,
		other: m.course_count_other
	};

	const subtitle = $derived(
		card.counts.length === 0
			? [m.course_no_resources()]
			: card.counts.map(({ kind, count }) => counts[kind]({ count }))
	);
	const finished = $derived(
		completion !== undefined && completion.tracked > 0 && completion.done === completion.tracked
	);
	const id = $props.id();
</script>

<!-- The heading holds the toggle, so heading navigation finds every section, as on the Quizzes
     tab. -->
<div class={['section', { open, finished, deferred }]} id="section-{card.section.id}">
	<h3 class="heading">
		<button
			type="button"
			class="toggle"
			aria-expanded={open}
			aria-controls="{id}-body"
			onclick={() => (open = !open)}
		>
			<span class="badge" aria-hidden="true">
				{formatNumber(card.ordinal)}
			</span>
			<span class="titles">
				<!-- A section the teacher named is in their language; the fallback is the UI's. -->
				<span class="title" lang={card.title === null ? undefined : ''}
					>{card.title ?? m.course_section_fallback({ number: card.ordinal })}</span
				>
				<span class="subtitle"><Pieces parts={subtitle} /></span>
			</span>
			<IconCaretDown class="chevron" aria-hidden="true" />
		</button>
	</h3>
	<!-- Closed, the section stays findable: the browser's find opens it on a match. -->
	<div
		class="body"
		id="{id}-body"
		hidden={open ? undefined : 'until-found'}
		onbeforematch={() => (open = true)}
	>
		<div class="contents">
			{#if card.summary}
				<aside class="callout">
					<IconInfo class="callout-icon" aria-hidden="true" />
					<TeacherHtml html={card.summary} size="sm" />
				</aside>
			{/if}
			{#if card.blocks.length > 0}
				<Blocks blocks={card.blocks} {courseId} {language} {progress} {lastSeen} {now} />
			{:else if !card.summary}
				<p class="nothing">{m.course_section_empty()}</p>
			{/if}
		</div>
	</div>
</div>

<style>
	.section {
		--row-bg: color-mix(in oklch, var(--bg) 75%, var(--surface));
		--row-hover: var(--surface-hover);
		border-radius: var(--r-2xs);
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	:global(li:first-child) > .section {
		border-start-start-radius: var(--r-lg);
		border-start-end-radius: var(--r-lg);
	}

	:global(li:last-child) > .section {
		border-end-start-radius: var(--r-lg);
		border-end-end-radius: var(--r-lg);
	}

	.deferred {
		content-visibility: auto;
		contain-intrinsic-block-size: auto 76px;
	}

	.heading {
		margin: 0;
		border-radius: inherit;
		font: inherit;
	}

	.toggle {
		display: grid;
		grid-template-columns: 32px minmax(0, 1fr) auto;
		align-items: center;
		gap: 14px;
		inline-size: 100%;
		padding: 14px 18px 14px 16px;
		border: 0;
		border-radius: inherit;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
		transition: background-color var(--dur-fast) var(--ease-out);
		touch-action: manipulation;
		-webkit-tap-highlight-color: transparent;
	}

	@media (hover: hover) {
		.toggle:hover {
			background: var(--state-hover);
			transition-duration: 0s;
		}
	}

	.toggle:focus-visible {
		outline-offset: -2px;
	}

	.open .toggle {
		border-end-start-radius: var(--r-2xs);
		border-end-end-radius: var(--r-2xs);
	}

	/* The section's number in a small tonal chip, as the app's icon chips are. */
	.badge {
		display: grid;
		place-items: center;
		inline-size: 32px;
		block-size: 32px;
		border-radius: var(--r-sm);
		background: var(--course-container);
		color: var(--course-ink);
		font: var(--type-ui-strong);
		font-variant-numeric: tabular-nums;
		transition:
			background-color var(--dur-base) var(--ease-out),
			color var(--dur-base) var(--ease-out);
	}

	/* Filled once all of it is done: the caret says it is open. */
	.finished .badge {
		background: var(--course-bar);
		color: var(--surface);
	}

	.titles {
		display: grid;
		gap: 2px;
		min-inline-size: 0;
	}

	.title {
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
		overflow-wrap: anywhere;
	}

	.subtitle {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.toggle :global(.chevron) {
		inline-size: var(--icon);
		block-size: var(--icon);
		color: var(--text-muted);
		transition: transform var(--dur-spring) var(--spring-standard);
	}

	.open .toggle :global(.chevron) {
		transform: rotate(180deg);
	}

	.contents {
		display: grid;
		gap: 16px;
		padding: 2px 10px 12px;
	}

	/* Opening, the contents settle in from under the header; closing is instant. */
	.open .contents {
		animation: contents-in var(--dur-base) var(--ease-out);
	}

	@keyframes contents-in {
		from {
			opacity: 0;
			transform: translateY(-6px);
		}
	}

	.callout {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 12px;
		padding: 14px 16px;
		border-radius: var(--r-md);
		background: var(--course-container);
	}

	.callout :global(.callout-icon) {
		inline-size: var(--icon);
		block-size: var(--icon);
		margin-block-start: 1px;
		color: var(--course-ink);
	}

	.nothing {
		padding: 8px 10px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	@media (prefers-reduced-motion: reduce) {
		.badge,
		.toggle :global(.chevron) {
			transition: none;
		}

		.open .contents {
			animation: none;
		}
	}

	/* The number's line is no taller than its square. */
	:global(html[data-large-text]) .badge {
		font-size: min(0.875rem, 24px);
		line-height: 1;
	}

	/* On a zoomed page the name goes under the section's number. */
	@media (width < 280px) {
		.titles {
			grid-area: 2 / 1 / 3 / -1;
		}

		.toggle :global(.chevron) {
			grid-column: 3;
		}
	}
</style>
