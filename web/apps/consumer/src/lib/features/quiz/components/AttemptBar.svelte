<script lang="ts">
	import IconPaperPlane from '~icons/ph/paper-plane-tilt';
	import IconX from '~icons/ph/x';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { stickyStrip } from '#lib/ui/stickyStrip.ts';
	import { whenCut } from '#lib/ui/whenCut.ts';
	import type { SaveState } from '../attempt.svelte.ts';
	import type { TimerPhase } from '../model.ts';
	import SaveStatus from './SaveStatus.svelte';
	import Timer from './Timer.svelte';

	interface Props {
		course: string | undefined;
		name: string;
		/** Whether the bar has no room for all of either: the page then says it in full. */
		courseCut?: boolean;
		nameCut?: boolean;
		saveState: SaveState;
		onretry: () => void;
		/** The countdown, when it shows: milliseconds left and how urgent they are. */
		countdown: { left: number; phase: TimerPhase } | null;
		/**
		 * Finish in the bar, where the page itself doesn't offer it yet: on tablets, before the
		 * last page (the dock has it there, the side card from 1024 px).
		 */
		finish: boolean;
		finishDisabled: boolean;
		onfinish: () => void;
		onexit: () => void;
	}

	let {
		course,
		name,
		courseCut = $bindable(false),
		nameCut = $bindable(false),
		saveState,
		onretry,
		countdown,
		finish,
		finishDisabled,
		onfinish,
		onexit
	}: Props = $props();
</script>

<header class="bar" {@attach stickyStrip}>
	<IconButton icon={IconX} label={m.quiz_exit()} onclick={onexit} />
	<div class="titles">
		<p class="course" {@attach whenCut((cut) => (courseCut = cut))}>{course ?? ''}</p>
		<p class="name" {@attach whenCut((cut) => (nameCut = cut))}>{name}</p>
	</div>
	<SaveStatus state={saveState} {onretry} />
	{#if countdown}
		<Timer left={countdown.left} phase={countdown.phase} />
	{/if}
	{#if finish}
		<span class="finish">
			<Button
				variant="tonal"
				size="sm"
				icon={IconPaperPlane}
				disabled={finishDisabled}
				onclick={onfinish}
			>
				{m.quiz_finish()}
			</Button>
		</span>
	{/if}
</header>

<style>
	.bar {
		/* As far in as the page's column, which stands in the middle of a wide window. */
		--inset: max(var(--gutter), (100% - var(--w-dashboard)) / 2);
		position: sticky;
		inset-block-start: 0;
		z-index: var(--z-topbar);
		display: flex;
		align-items: center;
		gap: 12px;
		min-block-size: calc(var(--bar-h) + var(--safe-top));
		/* The shell keeps the page clear of a turned phone's housing: the bar goes on to the edges. */
		margin-inline: calc(-1 * var(--safe-left)) calc(-1 * var(--safe-right));
		padding: var(--safe-top) calc(var(--inset) + var(--safe-right)) 0
			calc(max(8px, var(--inset) - 8px) + var(--safe-left));
		border-block-end: 1px solid var(--hairline);
		background: var(--veil);
		backdrop-filter: var(--veil-filter);
	}

	.titles {
		display: grid;
		flex: 1 1 auto;
		min-inline-size: 0;
		padding-block: 6px;
	}

	.course {
		overflow: hidden;
		color: var(--course-ink);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-overflow: ellipsis;
		text-transform: uppercase;
		white-space: nowrap;
	}

	/* On two lines where one is too short: the bar grows, and tells the page how far (`stickyStrip`). */
	.name {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		font: var(--type-title-s);
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	/*
	 * In enlarged text a phone has a few letters' room beside the clock, a small tablet beside the clock
	 * and the button, and rows of titles would leave the field being written in none over the keyboard:
	 * only screen readers find them here, and the page says both in full (one pixel wide, they count as
	 * cut).
	 */
	@media (width < 720px) {
		:global(html[data-large-text]) .titles {
			overflow: hidden;
			block-size: 1px;
			padding-block: 0;
			clip-path: inset(50%);
		}

		:global(html[data-large-text]) .course {
			inline-size: 1px;
		}

		:global(html[data-large-text]) .name {
			inline-size: 1px;
			white-space: nowrap;
		}
	}

	/* So in a page zoomed to 200% or 300%, where the clock goes under the rest if even that is too wide. */
	@media (width < 320px) {
		.bar {
			flex-wrap: wrap;
			row-gap: 0;
		}

		.bar > :global(.timer) {
			margin-inline-start: auto;
		}

		.titles {
			flex-basis: 0;
			overflow: hidden;
			block-size: 1px;
			padding-block: 0;
			clip-path: inset(50%);
		}

		.course,
		.name {
			inline-size: 1px;
			white-space: nowrap;
		}
	}

	.finish {
		display: none;
	}

	@media (600px <= width < 1024px) {
		.finish {
			display: inline-flex;
		}
	}
</style>
