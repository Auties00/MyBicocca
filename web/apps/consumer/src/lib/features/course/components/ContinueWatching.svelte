<script lang="ts">
	import IconArrowElbowDownRight from '~icons/ph/arrow-elbow-down-right';
	import IconPlay from '~icons/ph/play-fill';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import type { CourseState } from '../course.svelte.ts';
	import { formatClock, formatClockLong } from '../format.ts';
	import { coursePath, moduleAnchor } from '../links.ts';
	import { pickRecording, progressRatio } from '../video/progress.ts';
	import VideoThumbnail from './VideoThumbnail.svelte';

	interface Props {
		course: CourseState;
	}

	let { course }: Props = $props();

	const item = $derived(pickRecording(course.playlist, course.progress.data ?? {}));
	const progress = $derived(item && course.progress.data?.[item.cmId]);
	const started = $derived(progress !== undefined && !progress.completed && progress.position > 0);
	const id = $props.id();
</script>

{#if item}
	{@const href = coursePath(course.id, 'video', item.cmId)}
	<article class="watch" aria-labelledby="{id}-title">
		<a class="thumb" {href} tabindex="-1" aria-hidden="true">
			<VideoThumbnail entryId={progress?.entryId ?? null} />
			{#if started && progress}
				<span class="time">
					{formatClock(progress.position)} / {progress.duration > 0
						? formatClock(progress.duration)
						: '—:—'}
				</span>
				<span class="bar" style:--progress={progressRatio(progress)}></span>
			{/if}
		</a>
		<div class="text">
			<p class="kicker">{started ? m.course_continue_kicker() : m.course_next_kicker()}</p>
			<h2 class="title" id="{id}-title">{item.title}</h2>
			<p class="section">
				{item.sectionTitle ?? m.course_section_fallback({ number: item.sectionOrdinal })}
			</p>
		</div>
		<div class="actions">
			<Button
				variant="solid"
				size="lg"
				icon={IconPlay}
				{href}
				full
				label={started && progress
					? m.course_resume_at({ title: item.title, time: formatClockLong(progress.position) })
					: m.course_watch_title({ title: item.title })}
			>
				{started ? m.course_resume() : m.course_watch()}
			</Button>
			<IconButton
				icon={IconArrowElbowDownRight}
				label={m.course_go_to_lesson()}
				variant="tonal"
				size="lg"
				href={moduleAnchor(course.id, item.cmId)}
			/>
		</div>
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
		<div class="actions">
			<Skeleton height="var(--control-h-lg)" radius="var(--r-pill)" />
			<Skeleton width="var(--control-h-lg)" height="var(--control-h-lg)" radius="var(--r-pill)" />
		</div>
	</div>
{/if}

<style>
	/* A card of the page's surfaces, as Services' groups are: no shadow lifts it off the page. */
	.watch {
		display: grid;
		grid-template-areas: 'thumb' 'text' 'actions';
		grid-template-columns: minmax(0, 1fr);
		gap: 12px;
		padding: 12px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	.thumb {
		grid-area: thumb;
		position: relative;
		display: block;
		overflow: hidden;
		aspect-ratio: 16 / 10;
		border-radius: var(--r-sm);
		background: var(--surface-sunken);
	}

	.time {
		position: absolute;
		inset: auto 10px 14px auto;
		padding: 3px 10px;
		border-radius: var(--r-pill);
		background: oklch(0% 0 0 / 0.6);
		color: oklch(100% 0 0);
		font: var(--type-label);
		font-variant-numeric: tabular-nums;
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
		grid-area: text;
		align-self: end;
		display: grid;
		/* No wider than the card, or a long name runs out of it. */
		grid-template-columns: minmax(0, 1fr);
		gap: 2px;
		padding-inline: 6px;
	}

	.kicker {
		color: var(--course-ink);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.title {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
	}

	.title-lines {
		font: var(--type-title-s);
	}

	.meta-line {
		font: var(--type-meta);
	}

	/* Whole, on as many lines as it takes: nothing else on the page says which part it is in. */
	.section {
		color: var(--text-muted);
		font: var(--type-meta);
		overflow-wrap: break-word;
	}

	.actions {
		grid-area: actions;
		align-self: start;
		display: flex;
		gap: 8px;
		padding: 2px;
	}

	.actions > :global(:first-child) {
		flex: 1;
	}

	/* On a phone and a tablet the card is one band under the header: the frame small on the left. */
	@container (width >= 340px) {
		.watch {
			grid-template-areas: 'thumb text' 'thumb actions';
			grid-template-columns: 128px minmax(0, 1fr);
			column-gap: 14px;
			row-gap: 10px;
		}

		.thumb {
			align-self: start;
		}
	}

	@container (width >= 640px) {
		.watch {
			grid-template-areas: 'thumb text actions';
			grid-template-columns: 160px minmax(0, 1fr) auto;
			align-items: center;
		}

		.actions {
			align-self: center;
		}

		.actions > :global(:first-child) {
			flex: none;
			inline-size: auto;
		}
	}

	/* The frame goes over the text once the text beside it holds few words. */
	:global(html[data-large-text]) .time {
		font-size: min(0.75rem, 14px);
		white-space: nowrap;
	}

	:global(html[data-large-text]) .title {
		display: block;
	}

	/* Side by side while the button's word fits whole, otherwise one under the other. */
	:global(html[data-large-text]) .actions {
		flex-wrap: wrap;
	}

	:global(html[data-large-text]) .actions > :global(:first-child) {
		flex: 1 1 auto;
	}

	@container (width < 18rem) {
		:global(html[data-large-text]) .watch {
			grid-template-areas: 'thumb' 'text' 'actions';
			grid-template-columns: minmax(0, 1fr);
		}
	}

	/* On a zoomed page too. */
	@media (width < 280px) {
		.actions {
			flex-wrap: wrap;
		}

		.actions > :global(:first-child) {
			flex: 1 1 auto;
		}
	}
</style>
