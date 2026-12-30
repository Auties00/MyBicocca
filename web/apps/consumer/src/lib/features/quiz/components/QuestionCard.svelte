<script lang="ts">
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconCaretDown from '~icons/ph/caret-down';
	import IconChatText from '~icons/ph/chat-centered-text';
	import IconFlag from '~icons/ph/flag';
	import IconFlagFill from '~icons/ph/flag-fill';
	import IconInfo from '~icons/ph/info';
	import IconLightbulb from '~icons/ph/lightbulb';
	import IconSealCheck from '~icons/ph/seal-check';
	import IconWarning from '~icons/ph/warning-circle';
	import TeacherHtml from '#lib/features/course/components/TeacherHtml.svelte';
	import { formatNumber } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import StatusChip from '#lib/ui/StatusChip.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import Textarea from '#lib/ui/Textarea.svelte';
	import type { Status } from '#lib/ui/types.ts';
	import { verdictLabels } from '../format.ts';
	import { verdictOf, type Verdict } from '../model.ts';
	import {
		htmlToEssay,
		onlyNearlyExact,
		textToHtml,
		type Question,
		type Response
	} from '../questions.ts';
	import ChoiceAnswer from './ChoiceAnswer.svelte';
	import ClozeAnswer from './ClozeAnswer.svelte';
	import NotSaved from './NotSaved.svelte';

	interface Props {
		question: Question;
		mode: 'attempt' | 'review';
		response?: Response;
		flagged?: boolean;
		/** While the page saves, loads or submits. */
		disabled?: boolean;
		/** The answers are not being saved: said beside the field too, while one is written on a phone. */
		unsaved?: 'error' | 'offline';
		/** The attempt on the e-learning site, for questions answered there. */
		moodleUrl?: `https://${string}`;
		/** In a review: its head opens and closes it. */
		folds?: boolean;
		folded?: boolean;
		onanswer?: (name: string, value: string) => void;
		onflag?: () => void;
	}

	let {
		question,
		mode,
		response = {},
		flagged = false,
		disabled = false,
		unsaved,
		moodleUrl,
		folds = false,
		folded = $bindable(false),
		onanswer,
		onflag
	}: Props = $props();

	const review = $derived(mode === 'review');
	const body = $derived(question.body);
	const info = $derived(body.kind === 'info');
	const verdict = $derived(review ? verdictOf(question.state) : null);
	const STATUS: Record<Verdict, Status> = {
		correct: 'success',
		partial: 'warning',
		wrong: 'danger',
		unanswered: 'neutral',
		pending: 'pending'
	};
	const points = $derived(
		question.maxMark !== null && question.maxMark > 0
			? m.quiz_points({
					count: question.maxMark,
					value: formatNumber(question.maxMark, { maximumFractionDigits: 2 })
				})
			: null
	);
	const score = $derived(
		review && question.mark !== null && question.maxMark !== null && question.maxMark > 0
			? {
					mark: formatNumber(question.mark, { maximumFractionDigits: 2 }),
					max: formatNumber(question.maxMark, { maximumFractionDigits: 2 })
				}
			: null
	);
	/* A right answer says it already, but for a number that was only near enough. */
	const rightAnswer = $derived(
		review && (verdict !== 'correct' || onlyNearlyExact(question)) ? question.rightAnswer : null
	);
	const headingId = $props.id();

	/*
	 * Essays Moodle keeps as HTML are written as plain text and sent as HTML. What the student
	 * types stays as typed: converting it back on every key would eat trailing spaces.
	 */
	let essayDraft = $state<string>();
	const essayText = $derived.by(() => {
		if (body.kind !== 'essay' || body.name === null) return '';
		const value = response[body.name] ?? body.value;
		return body.html ? htmlToEssay(value) : value;
	});

	function answerEssay(name: string, html: boolean, text: string) {
		essayDraft = text;
		onanswer?.(name, html ? textToHtml(text) : text);
	}
</script>

<!-- Focusable from script only: the navigator and the submit check bring the student here. -->
<article
	class={['question', { info, review, folds, folded }, verdict && `verdict-${verdict}`]}
	id="question-{question.slot}"
	aria-labelledby={headingId}
	tabindex="-1"
>
	<header class="head">
		<div class="which">
			<h2 class="number" id={headingId}>
				{#if info}
					<IconInfo aria-hidden="true" />{m.quiz_information()}
				{:else if folds}
					<button
						type="button"
						class="fold"
						aria-expanded={!folded}
						aria-controls="{headingId}-body"
						onclick={() => (folded = !folded)}
					>
						{m.quiz_question({ number: question.number ?? '' })}
					</button>
				{:else}
					{m.quiz_question({ number: question.number ?? '' })}
				{/if}
			</h2>
			{#if points && !review}<span class="points">{points}</span>{/if}
		</div>
		<span class="end">
			{#if verdict}
				<StatusChip status={STATUS[verdict]} label={verdictLabels[verdict]()} size="sm" />
			{/if}
			{#if score}
				<span class="score" aria-hidden="true">{m.quiz_score_short(score)}</span>
				<span class="sr-only">{m.quiz_score(score)}</span>
			{/if}
			{#if folds}<IconCaretDown class="caret" aria-hidden="true" />{/if}
			{#if !review && !info && onflag}
				<Button
					size="sm"
					variant="ghost"
					icon={flagged ? IconFlagFill : IconFlag}
					label={m.quiz_flag_question()}
					pressed={flagged}
					{disabled}
					onclick={onflag}
				>
					{m.quiz_flag()}
				</Button>
			{/if}
		</span>
	</header>

	<!-- Folded, a question stays findable: the browser's find opens it on a match. -->
	<div
		class="body"
		id="{headingId}-body"
		hidden={folded ? 'until-found' : undefined}
		onbeforematch={() => (folded = false)}
	>
		{#if question.prompt}
			<div class="prompt"><TeacherHtml html={question.prompt} /></div>
		{/if}

		{#if body.kind === 'single' || body.kind === 'multi'}
			<ChoiceAnswer
				multi={body.kind === 'multi'}
				options={body.options}
				name={body.kind === 'single' ? body.name : ''}
				{response}
				{review}
				{disabled}
				{onanswer}
			/>
		{:else if body.kind === 'text'}
			{@const gap = body.gap}
			<div class={['text-answer', review && gap.mark]}>
				<TextField
					label={m.quiz_answer_label()}
					value={response[gap.name] ?? gap.value}
					inputmode={gap.numeric ? 'decimal' : 'text'}
					autocomplete="off"
					spellcheck={false}
					readonly={review}
					{disabled}
					oninput={(event) => onanswer?.(gap.name, event.currentTarget.value)}
				>
					{#snippet aside()}<NotSaved state={unsaved} />{/snippet}
				</TextField>
			</div>
		{:else if body.kind === 'essay'}
			{#if review || body.name === null}
				<div class="essay-response">
					<p class="caption">{m.quiz_your_answer()}</p>
					{#if body.html ? htmlToEssay(body.value) : body.value.trim()}
						<TeacherHtml html={body.html ? body.value : textToHtml(body.value)} />
					{:else}
						<p class="nothing">{m.quiz_no_answer_given()}</p>
					{/if}
				</div>
			{:else}
				{@const name = body.name}
				<Textarea
					label={m.quiz_essay_label()}
					placeholder={m.quiz_essay_placeholder()}
					value={essayDraft ?? essayText}
					rows={6}
					maxRows={20}
					{disabled}
					oninput={(event) => answerEssay(name, body.html, event.currentTarget.value)}
				>
					{#snippet aside()}<NotSaved state={unsaved} />{/snippet}
				</Textarea>
			{/if}
		{:else if body.kind === 'cloze'}
			<ClozeAnswer html={body.html} gaps={body.gaps} {response} {review} {disabled} {onanswer} />
		{:else if body.kind === 'unsupported'}
			<div class="unsupported">
				<TeacherHtml html={body.html} />
			</div>
			{#if !review}
				<div class="note">
					<IconWarning class="note-icon" aria-hidden="true" />
					<div class="note-text">
						<p>{m.quiz_unsupported()}</p>
						{#if moodleUrl}
							<Button size="sm" variant="tonal" href={moodleUrl} trailingIcon={IconArrowSquareOut}>
								{m.quiz_open_moodle()}
							</Button>
						{/if}
					</div>
				</div>
			{:else if moodleUrl}
				<!-- What the student placed may only show on the site, as for images to drag onto. -->
				<div class="elsewhere">
					<Button size="sm" variant="ghost" href={moodleUrl} trailingIcon={IconArrowSquareOut}>
						{m.quiz_see_on_moodle()}
					</Button>
				</div>
			{/if}
		{/if}

		{#if question.validation && !review}
			<p class="validation" role="status">
				<IconWarning aria-hidden="true" />{question.validation}
			</p>
		{/if}

		{#if review && (rightAnswer || question.feedback || question.comment)}
			<div class="outcome">
				{#if rightAnswer}
					<section class="tile right">
						<h3 class="tile-title"><IconSealCheck aria-hidden="true" />{m.quiz_right_answer()}</h3>
						<TeacherHtml html={rightAnswer} size="sm" />
					</section>
				{/if}
				{#if question.feedback}
					<section class="tile feedback">
						<h3 class="tile-title"><IconLightbulb aria-hidden="true" />{m.quiz_feedback()}</h3>
						<TeacherHtml html={question.feedback} size="sm" />
					</section>
				{/if}
				{#if question.comment}
					<section class="tile comment">
						<h3 class="tile-title">
							<IconChatText aria-hidden="true" />{m.quiz_teacher_comment()}
						</h3>
						<TeacherHtml html={question.comment} size="sm" />
					</section>
				{/if}
			</div>
		{/if}
	</div>
</article>

<style>
	.question {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		min-inline-size: 0;
		padding: 20px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
		scroll-margin-block: calc(var(--shell-inset-top) + 24px);
	}

	.body {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
		min-inline-size: 0;
		padding-block-start: 16px;
	}

	.body[hidden] {
		display: block;
		padding: 0;
	}

	/* The head's whole face folds the card, out to its edges. */
	.folds {
		position: relative;
	}

	.folds .head {
		position: relative;
		margin: -20px;
		padding: 20px;
		border-radius: var(--r-lg);
		cursor: pointer;
	}

	.fold {
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		letter-spacing: inherit;
		text-transform: inherit;
		text-align: start;
		cursor: pointer;
		outline: none;
	}

	.fold::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
	}

	.fold:focus-visible::after {
		border-radius: var(--r-lg);
		outline: 2px solid var(--focus);
		outline-offset: -2px;
	}

	@media (hover: hover) {
		.folds .head:hover {
			background: var(--state-hover);
		}
	}

	.end :global(.caret) {
		inline-size: var(--icon);
		block-size: var(--icon);
		color: var(--text-muted);
		transition: transform var(--dur-spring) var(--spring-standard);
	}

	.folds:not(.folded) .end :global(.caret) {
		transform: rotate(180deg);
	}

	.folded {
		padding-block: 14px;
	}

	.folded .head {
		margin-block: -14px;
		padding-block: 14px;
	}

	@media (prefers-reduced-motion: reduce) {
		.end :global(.caret) {
			transition: none;
		}
	}

	/* Nothing opens on paper. */
	@media print {
		.body[hidden] {
			display: grid;
			padding-block-start: 16px;
			content-visibility: visible;
		}

		.end :global(.caret) {
			display: none;
		}
	}

	.question:focus {
		outline: none;
	}

	@container (width >= 560px) {
		.question {
			padding: 24px 28px;
		}

		.folds .head {
			margin: -24px -28px;
			padding: 24px 28px;
		}

		.folded {
			padding-block: 14px;
		}

		.folded .head {
			margin-block: -14px;
			padding-block: 14px;
		}
	}

	.info {
		background: color-mix(in oklch, var(--course-container) 45%, var(--surface));
		box-shadow: none;
	}

	.review.verdict-correct {
		box-shadow:
			var(--elev-1),
			inset 3px 0 0 var(--success);
	}

	.review.verdict-partial {
		box-shadow:
			var(--elev-1),
			inset 3px 0 0 var(--warning);
	}

	.review.verdict-wrong {
		box-shadow:
			var(--elev-1),
			inset 3px 0 0 var(--danger);
	}

	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 6px 12px;
		min-block-size: 32px;
	}

	.which {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px 12px;
		min-inline-size: 0;
	}

	.number {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--course-ink);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.number :global(svg) {
		inline-size: 16px;
		block-size: 16px;
	}

	.points,
	.score {
		color: var(--text-muted);
		font: var(--type-meta);
		font-variant-numeric: tabular-nums;
	}

	.end {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
	}

	/* The flag's sign or its word stands on the card's edge, whichever side it falls on. Pressed or
	   not it takes the same room, so pressing it never sends it to another line. */
	.end > :global(.btn.ghost) {
		margin-inline: -12px;
	}

	.prompt {
		min-inline-size: 0;
	}

	.prompt :global(.prose) {
		font-size: 1.0625rem;
	}

	/* An item the student dragged into a gap, as it sits there on the site. */
	.prompt :global(mark) {
		padding: 1px 8px;
		border-radius: var(--r-pill);
		background: var(--course-container);
		box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--course-bar) 40%, transparent);
		color: var(--text);
		box-decoration-break: clone;
	}

	.text-answer {
		max-inline-size: 420px;
	}

	.text-answer.correct :global(.box) {
		box-shadow: inset 0 0 0 1.5px var(--success);
		background: var(--success-container);
	}

	.text-answer.incorrect :global(.box) {
		box-shadow: inset 0 0 0 1.5px var(--danger);
		background: var(--danger-container);
	}

	.text-answer.partial :global(.box) {
		box-shadow: inset 0 0 0 1.5px var(--warning);
		background: var(--warning-container);
	}

	.essay-response {
		display: grid;
		gap: 6px;
		padding: 14px 16px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}

	/*
	 * An answer grows with its text, but Safari 26 does not keep the line being written in sight as the
	 * field grows: with the keyboard open the tenth line, at 200% the eighth, went behind the row at the
	 * page's foot. On iPhones and iPads the field keeps its six lines and scrolls inside, as it does
	 * before Safari 26.2, which cannot let it grow. Safari puts it in the middle of what the keyboard
	 * leaves in sight, where the row covers the end: on a phone it is never taller than six lines at the
	 * text's usual size, for six at 200% reach behind the row.
	 */
	@supports (-webkit-touch-callout: none) and (field-sizing: content) {
		.question :global(textarea) {
			field-sizing: fixed;
		}

		@media (width < 600px) {
			.question :global(textarea) {
				min-block-size: 164px;
			}
		}

		/*
		 * A screen as short as the iPhone SE's (667 px; 693 px for others zoomed by iOS): 300 px are left
		 * over the keyboard, and the row grows to 95 px as its words wrap, so in larger text the field is
		 * lower still, two lines at 200%. By the screen's height: the window's changes with the keyboard.
		 */
		@media (width < 600px) and (max-device-height: 700px) {
			.question :global(textarea) {
				block-size: clamp(100px, 420px - 16rem, 164px);
				min-block-size: 0;
			}
		}
	}

	.caption {
		color: var(--text-muted);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.nothing {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.unsupported {
		padding: 14px 16px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
		opacity: 0.85;
	}

	/* What the student would drag, one chip each. */
	.unsupported :global(ul) {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 8px 0 0;
		padding: 0;
		list-style: none;
	}

	.unsupported :global(li) {
		margin: 0;
		padding: 4px 12px;
		border-radius: var(--r-pill);
		background: var(--surface);
		box-shadow: inset 0 0 0 1px var(--hairline-strong);
		font: var(--type-ui);
	}

	.note {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: start;
		gap: 10px 12px;
		padding: 14px 16px;
		border-radius: var(--r-md);
		background: var(--warning-container);
		color: var(--on-warning-container);
		font: var(--type-ui);
	}

	.note :global(.note-icon) {
		inline-size: var(--icon);
		block-size: var(--icon);
	}

	.elsewhere {
		margin-block-start: -8px;
	}

	.note-text {
		display: grid;
		justify-items: start;
		gap: 10px;
	}

	.validation {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--danger);
		font: var(--type-meta);
		font-weight: 550;
	}

	.validation :global(svg) {
		inline-size: 16px;
		block-size: 16px;
		flex-shrink: 0;
	}

	.outcome {
		display: grid;
		gap: 2px;
	}

	.tile {
		display: grid;
		gap: 6px;
		padding: 14px 16px;
		border-radius: var(--r-2xs);
	}

	.tile:first-child {
		border-start-start-radius: var(--r-md);
		border-start-end-radius: var(--r-md);
	}

	.tile:last-child {
		border-end-start-radius: var(--r-md);
		border-end-end-radius: var(--r-md);
	}

	.tile-title {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.tile-title :global(svg) {
		inline-size: 16px;
		block-size: 16px;
	}

	.right {
		background: var(--success-container);
	}

	.right .tile-title {
		color: var(--on-success-container);
	}

	/* Two right answers come as "Merge sort, Insertion sort", each in a paragraph of its own. */
	.right :global(p) {
		display: inline;
		margin: 0;
	}

	.feedback {
		background: var(--surface-sunken);
	}

	.feedback .tile-title {
		color: var(--text-muted);
	}

	.comment {
		background: var(--info-container);
	}

	.comment .tile-title {
		color: var(--on-info-container);
	}

	/* 130 px, a page zoomed to 300%: no word is wider than its card. */
	@media (width < 160px) {
		.question {
			padding: 12px;
			overflow-wrap: anywhere;
		}

		.folds .head {
			margin: -12px;
			padding: 12px;
		}

		.number {
			min-inline-size: 0;
		}
	}
</style>
