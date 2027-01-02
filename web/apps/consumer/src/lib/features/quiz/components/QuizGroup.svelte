<script lang="ts">
	import IconCaretDown from '~icons/ph/caret-down';
	import IconExam from '~icons/ph/exam';
	import { formatNumber } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Pieces from '#lib/ui/Pieces.svelte';
	import { groupTitle } from '../format.ts';
	import { completionOf, sectionNumber, type QuizGroup, type QuizItem } from '../model.ts';
	import QuizRow from './QuizRow.svelte';

	interface Props {
		group: QuizGroup;
		/** The group's quizzes the filter keeps. */
		items: readonly QuizItem[];
		open: boolean;
		/** Rendered only once near the screen: for sections far down a long list. */
		deferred?: boolean;
		courseId: number;
		language: string;
		now: Date;
	}

	let {
		group,
		items,
		open = $bindable(),
		deferred = false,
		courseId,
		language,
		now
	}: Props = $props();

	const title = $derived(groupTitle(group));
	/* The section's number on the Content tab, so a filter never renumbers the badges. */
	const number = $derived(sectionNumber(group));
	const completion = $derived(completionOf(group.items));
	/* Under a filter the section says how many of its quizzes show, so none seem to be missing. */
	const subtitle = $derived(
		[
			items.length < group.items.length
				? m.quiz_count_shown({ shown: items.length, count: group.items.length })
				: m.quiz_count({ count: group.items.length }),
			completion.done > 0 && m.quiz_group_done({ count: completion.done })
		].filter((part) => part !== false)
	);
	const finished = $derived(completion.total > 0 && completion.done === completion.total);
	const id = $props.id();
</script>

<!-- The heading holds the toggle, so heading navigation still finds every section. -->
<div class={['group', { open, finished, deferred }]} id="quiz-group-{group.key}">
	<h3 class="heading">
		<button
			type="button"
			class="toggle"
			aria-expanded={open}
			aria-controls="{id}-rows"
			onclick={() => (open = !open)}
		>
			<span class="badge" aria-hidden="true">
				{#if number !== null}
					<span class="digit">{formatNumber(number)}</span>
				{:else}
					<IconExam class="glyph" />
				{/if}
			</span>
			<span class="titles">
				<span class="title">{title}</span>
				<span class="subtitle"><Pieces parts={subtitle} /></span>
			</span>
			<IconCaretDown class="chevron" aria-hidden="true" />
		</button>
	</h3>
	<!-- Closed, the rows stay findable: the browser's find opens the section on a match. -->
	<div
		class="body"
		id="{id}-rows"
		hidden={open ? undefined : 'until-found'}
		onbeforematch={() => (open = true)}
	>
		<ul class="rows">
			{#each items as item (item.quiz.id)}
				<QuizRow {item} {courseId} {language} {now} />
			{/each}
		</ul>
	</div>
</div>

<style>
	.group {
		--row-fill: var(--row-tint);
		border-radius: var(--r-2xs);
		background: var(--surface);
		box-shadow: var(--inner-light);
		scroll-margin-block-start: calc(var(--shell-inset-top) + var(--control-h-lg) + 16px);
	}

	:global(li:first-child) > .group {
		border-start-start-radius: var(--r-lg);
		border-start-end-radius: var(--r-lg);
	}

	:global(li:last-child) > .group {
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

	.badge {
		position: relative;
		display: grid;
		place-items: center;
		inline-size: 32px;
		block-size: 32px;
		border-radius: var(--r-sm);
		background: var(--course-container);
		color: var(--course-ink);
		transition: background-color var(--dur-base) var(--ease-out);
	}

	.digit {
		position: relative;
		font: var(--type-ui-strong);
		font-variant-numeric: lining-nums tabular-nums;
		transition: color var(--dur-base) var(--ease-out);
	}

	.badge :global(.glyph) {
		position: relative;
		inline-size: var(--icon);
		block-size: var(--icon);
		transition: color var(--dur-base) var(--ease-out);
	}

	/* Filled once all of it is done, as on the Content tab: the caret says it is open. */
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

	.rows {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 2px 10px 10px;
		list-style: none;
	}

	/* Opening, the rows settle in from under the header; closing is instant. */
	.open .rows {
		animation: rows-in var(--dur-base) var(--ease-out);
	}

	@keyframes rows-in {
		from {
			opacity: 0;
			transform: translateY(-6px);
		}
	}

	.rows > :global(li) {
		border-radius: var(--r-2xs);
		box-shadow: none;
	}

	.rows > :global(li:first-child) {
		border-start-start-radius: var(--r-md);
		border-start-end-radius: var(--r-md);
	}

	.rows > :global(li:last-child) {
		border-end-start-radius: var(--r-md);
		border-end-end-radius: var(--r-md);
	}

	@media (prefers-reduced-motion: reduce) {
		.toggle :global(.chevron) {
			transition: none;
		}

		.open .rows {
			animation: none;
		}
	}

	/* The number's line is no taller than its square. */
	:global(html[data-large-text]) .digit {
		font-size: min(0.875rem, 24px);
		line-height: 1;
	}
</style>
