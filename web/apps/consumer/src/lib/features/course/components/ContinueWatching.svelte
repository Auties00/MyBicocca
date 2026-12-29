<script lang="ts">
	import IconPlay from '~icons/ph/play-fill';
	import { goto } from '$app/navigation';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import { isTypingTarget } from '#lib/ui/platform.ts';
	import { registerShortcuts } from '#lib/ui/shortcuts.svelte.ts';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import type { CourseState } from '../course.svelte.ts';
	import { formatClock, formatClockLong } from '../format.ts';
	import { coursePath } from '../links.ts';
	import { pickRecording, progressRatio } from '../video/progress.ts';
	import Pieces from '#lib/ui/Pieces.svelte';
	import VideoThumbnail from './VideoThumbnail.svelte';

	interface Props {
		course: CourseState;
	}

	let { course }: Props = $props();

	const item = $derived(pickRecording(course.playlist, course.progress.data ?? {}));
	const progress = $derived(item && course.progress.data?.[item.cmId]);
	const started = $derived(progress !== undefined && !progress.completed && progress.position > 0);
	/* Its section, and how far it was watched. */
	const where = $derived(
		[
			item && (item.sectionTitle ?? m.course_section_fallback({ number: item.sectionOrdinal })),
			started && progress
				? progress.duration > 0
					? m.course_video_position_value({
							position: formatClock(progress.position),
							total: formatClock(progress.duration)
						})
					: formatClock(progress.position)
				: undefined
		].filter((part) => part !== undefined)
	);
	const id = $props.id();

	registerShortcuts(() => item && [{ keys: [['v']], label: m.course_keys_watch() }]);

	function keydown(event: KeyboardEvent) {
		if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
		if (event.key.toLowerCase() !== 'v' || !item || isTypingTarget(event.target)) return;
		if (document.querySelector('dialog[open]')) return;
		event.preventDefault();
		void goto(coursePath(course.id, 'video', item.cmId));
	}
</script>

<svelte:window onkeydown={keydown} />

{#if item}
	{@const href = coursePath(course.id, 'video', item.cmId)}
	<!-- The whole band is one link, with one play sign: on the frame. -->
	<article class="watch" aria-labelledby="{id}-title">
		<span class="thumb" aria-hidden="true">
			<VideoThumbnail entryId={progress?.entryId ?? null} />
			<span class="play"><IconPlay /></span>
			{#if started && progress}
				<span class="bar" style:--progress={progressRatio(progress)}></span>
			{/if}
		</span>
		<div class="text">
			<p class="kicker">{started ? m.course_continue_kicker() : m.course_next_kicker()}</p>
			<h2 class="title" id="{id}-title">
				<a
					class="open"
					{href}
					aria-label={started && progress
						? m.course_resume_at({ title: item.title, time: formatClockLong(progress.position) })
						: m.course_watch_title({ title: item.title })}
				>
					{item.title}
				</a>
			</h2>
			<p class="where"><Pieces parts={where} /></p>
		</div>
		<span class="go" aria-hidden="true">
			<Button variant="solid" size="lg" {href} tabindex={-1}>
				{started ? m.course_resume() : m.course_watch()}
			</Button>
		</span>
	</article>
{:else}
	<!-- Until the contents say whether a recording comes, the card's place is kept by its shape. -->
	<div class="watch" aria-hidden="true">
		<span class="thumb"></span>
		<div class="text">
			<span class="kicker"><Skeleton variant="text" width="38%" /></span>
			<span class="title-lines"><Skeleton variant="text" lines={2} /></span>
			<span class="meta-line"><Skeleton variant="text" width="52%" /></span>
		</div>
		<span class="go">
			<Skeleton width="104px" height="var(--control-h-lg)" radius="var(--r-pill)" />
		</span>
	</div>
{/if}

<style>
	/* A card of the page's surfaces, as Services' groups are: no shadow lifts it off the page. */
	.watch {
		position: relative;
		display: grid;
		grid-template-columns: 96px minmax(0, 1fr);
		align-items: center;
		gap: 12px;
		padding: 12px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	@media (hover: hover) {
		.open:hover::after {
			background: var(--state-hover);
			transition-duration: 0s;
		}
	}

	.thumb {
		position: relative;
		display: grid;
		place-items: center;
		overflow: hidden;
		aspect-ratio: 16 / 10;
		border-radius: var(--r-sm);
		background: var(--surface-sunken);
	}

	.play {
		position: relative;
		display: grid;
		place-items: center;
		inline-size: 36px;
		block-size: 36px;
		border-radius: 50%;
		background: var(--surface);
		color: var(--course-ink);
	}

	.play :global(svg) {
		inline-size: 16px;
		block-size: 16px;
	}

	.bar {
		position: absolute;
		inset: auto 0 0;
		block-size: 4px;
		background: oklch(100% 0 0 / 0.35);
	}

	.bar::after {
		content: '';
		position: absolute;
		inset: 0;
		background: var(--course-bar);
		transform: scaleX(var(--progress));
		transform-origin: left;
	}

	.text {
		display: grid;
		/* No wider than the card, or a long name runs out of it. */
		grid-template-columns: minmax(0, 1fr);
		gap: 2px;
		min-inline-size: 0;
	}

	.kicker {
		color: var(--course-ink);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.title,
	.title-lines {
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
		overflow-wrap: break-word;
	}

	/* Whole, on as many lines as it takes, as the line under it: nothing else on the page names them. */
	.open {
		display: block;
		color: var(--text);
		text-decoration: none;
		overflow-wrap: break-word;
		outline: none;
	}

	/* The whole card opens the recording. */
	.open::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: var(--r-lg);
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	.open:active::after {
		background: var(--state-press);
		transition-duration: 0s;
	}

	.open:focus-visible::after {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	.meta-line {
		font: var(--type-meta);
	}

	.where {
		color: var(--text-muted);
		font: var(--type-meta);
		font-variant-numeric: tabular-nums;
		overflow-wrap: break-word;
	}

	/* The word for the play sign comes where the card has room beside its text. */
	.go {
		position: relative;
		display: none;
	}

	@container (width >= 640px) {
		.watch {
			grid-template-columns: 128px minmax(0, 1fr) auto;
			gap: 16px;
			padding: 12px 16px 12px 12px;
		}

		.go {
			display: block;
		}
	}

	/* On a zoomed page, or in enlarged text, the frame is a strip over the words. */
	@container (width < 270px) {
		.watch {
			grid-template-columns: minmax(0, 1fr);
		}

		.thumb {
			block-size: 64px;
			aspect-ratio: auto;
		}
	}

	@container (width < 18rem) {
		:global(html[data-large-text]) .watch {
			grid-template-columns: minmax(0, 1fr);
		}

		:global(html[data-large-text]) .thumb {
			block-size: 64px;
			aspect-ratio: auto;
		}
	}
</style>
