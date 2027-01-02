<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import IconArrowLeft from '~icons/ph/arrow-left';
	import IconCaretRight from '~icons/ph/caret-right';
	import IconSkipBack from '~icons/ph/skip-back';
	import IconSkipForward from '~icons/ph/skip-forward';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Immersive from '#lib/ui/Immersive.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { reducedMotion } from '#lib/ui/media.ts';
	import { getCourse } from '../../course.svelte.ts';
	import { coursePath, moduleAnchor } from '../../links.ts';
	import { continueWatching, progressRatio, progressSettled } from '../../video/progress.ts';
	import { formatPercent } from '#lib/format/numbers.ts';
	import Player from './Player.svelte';
	import Playlist from './Playlist.svelte';

	interface Props {
		cmId: number;
	}

	let { cmId }: Props = $props();

	const course = getCourse();
	const playlist = $derived(course.playlist);
	const index = $derived(playlist.findIndex((item) => item.cmId === cmId));
	const item = $derived(index >= 0 ? playlist[index] : undefined);
	const previous = $derived(index > 0 ? playlist[index - 1] : undefined);
	const next = $derived(
		index >= 0 && index < playlist.length - 1 ? playlist[index + 1] : undefined
	);
	const progress = $derived(course.progress.data ?? {});
	const saved = $derived(progress[cmId]);
	const lastSeen = $derived(continueWatching(progress, course.id)?.cmId);
	const title = $derived(item?.title ?? saved?.title ?? m.course_video_fallback_title());
	const section = $derived(
		item
			? (item.sectionTitle ?? m.course_section_fallback({ number: item.sectionOrdinal }))
			: saved?.sectionTitle
	);
	const watched = $derived(item?.completed === true || saved?.completed === true);
	/* What the teacher named is in their language (lang=""); the fallbacks are the UI's. */
	const sectionNamed = $derived(item ? item.sectionTitle !== null : !!saved?.sectionTitle);
	const titleNamed = $derived(item !== undefined || saved?.title !== undefined);
	/* Until the course's contents tell both names their room is kept, or the list would move down. */
	const naming = $derived(
		!titleNamed && course.contents.data === undefined && course.contents.status === 'pending'
	);

	const hrefOf = (target: number) => coursePath(course.id, 'video', target);
	/* Another recording leaves the page where it is. Chosen by hand it comes into sight, if it isn't. */
	const play = (target: { cmId: number } | undefined) =>
		target && goto(hrefOf(target.cmId), { replace: true, reset: false });

	const choose = (target: { cmId: number } | undefined) => void play(target)?.then(showPlayer);

	let bar = $state<HTMLElement>();
	let player = $state<HTMLElement>();
	function showPlayer() {
		if (!bar || !player || document.fullscreenElement) return;
		const { top, bottom } = player.getBoundingClientRect();
		if (top >= bar.getBoundingClientRect().bottom - 1 && bottom <= window.innerHeight + 1) return;
		// The page's scroll padding keeps it clear of the bar.
		player.scrollIntoView({
			block: 'nearest',
			behavior: reducedMotion.current ? 'instant' : 'smooth'
		});
	}

	/* Moving between recordings replaces the entry, so one Back leaves the player: to where it was
	   opened from, or to the course when it was opened on its own. */
	let fromApp = false;
	afterNavigate(({ from, type }) => {
		const moved = from?.url.pathname.includes('/video/') === true;
		fromApp ||= type !== 'enter' && from !== null && !moved;
		if (moved && type === 'link') showPlayer();
	});

	function back() {
		if (fromApp) history.back();
		else void goto(coursePath(course.id, 'content'), { replace: true });
	}
</script>

<svelte:head>
	<title>{title} · {course.title ?? m.app_name()}</title>
</svelte:head>

<Immersive />

<div class="watch" data-course={course.slot}>
	<header class="bar" bind:this={bar}>
		<IconButton icon={IconArrowLeft} label={m.course_video_back_to_course()} onclick={back} />
		<!-- The recording's own name is the heading under it. -->
		<p class="course-title">{course.title ?? ''}</p>
	</header>

	<div class="layout">
		<div class="primary">
			<div class="player" bind:this={player}>
				<Player
					courseId={course.id}
					{cmId}
					{title}
					sectionTitle={section ?? null}
					courseTitle={course.title ?? ''}
					manual={item?.manual === true}
					completed={item?.completed === true}
					{saved}
					ready={progressSettled(course.progress)}
					onprevious={previous ? () => choose(previous) : undefined}
					onnext={next ? () => choose(next) : undefined}
					onended={() => play(next)}
				/>
			</div>
			<div class="details">
				{#if section}
					<!-- Where the lesson's other material is. -->
					<p class="section">
						<a href={moduleAnchor(course.id, cmId)}>
							<span class="sr-only">{m.course_go_to_lesson()}: </span>
							<span lang={sectionNamed ? '' : undefined}>{section}</span>
							<IconCaretRight aria-hidden="true" />
						</a>
					</p>
				{:else if naming}
					<p class="section" aria-hidden="true">
						<Skeleton variant="text" width="min(200px, 45%)" />
					</p>
				{/if}
				<h1 class={['title', { naming }]} lang={titleNamed ? '' : undefined}>{title}</h1>
				<p class="status">
					{#if watched}
						{m.course_module_watched()}
					{:else if saved && progressRatio(saved) > 0.01}
						{m.course_module_watched_percent({ percent: formatPercent(progressRatio(saved)) })}
					{/if}
				</p>
				<div class="steps">
					<Button
						variant="tonal"
						icon={IconSkipBack}
						disabled={previous === undefined}
						href={previous ? hrefOf(previous.cmId) : undefined}
						data-sveltekit-replacestate
						data-sveltekit-reset="false"
						label={previous ? m.course_video_previous_named({ title: previous.title }) : undefined}
					>
						{m.course_video_previous()}
					</Button>
					<Button
						variant="tonal"
						trailingIcon={IconSkipForward}
						disabled={next === undefined}
						href={next ? hrefOf(next.cmId) : undefined}
						data-sveltekit-replacestate
						data-sveltekit-reset="false"
						label={next ? m.course_video_next_named({ title: next.title }) : undefined}
					>
						{m.course_video_next()}
					</Button>
				</div>
			</div>
		</div>
		<aside class="list">
			{#if playlist.length > 0}
				<Playlist items={playlist} courseId={course.id} current={cmId} {progress} {lastSeen} />
			{:else if course.contents.data === undefined}
				<div class="list-skeleton" aria-hidden="true">
					{#each { length: 5 }, row (row)}
						<Skeleton height="52px" radius="var(--r-md)" />
					{/each}
				</div>
			{/if}
		</aside>
	</div>
</div>

<style>
	/* Safari 17.5 made a row of minmax(0, 1fr) here no higher than the window: the list under the video
	   stayed out of the scroll's reach. */
	.watch {
		display: grid;
		grid-template-rows: auto 1fr;
		grid-template-columns: minmax(0, 1fr);
		min-block-size: 100dvh;
		background: var(--bg);
		container-type: inline-size;
	}

	.bar {
		position: sticky;
		inset-block-start: 0;
		z-index: var(--z-sticky);
		display: flex;
		align-items: center;
		gap: 8px;
		min-block-size: calc(var(--topbar-h) + var(--safe-top));
		/* The shell keeps the page clear of a turned phone's housing: the bar goes on to the edges. */
		margin-inline: calc(-1 * var(--safe-left)) calc(-1 * var(--safe-right));
		padding: var(--safe-top) calc(16px + var(--safe-right)) 0 calc(8px + var(--safe-left));
		background: var(--surface);
		box-shadow: 0 1px 0 var(--hairline);
	}

	.course-title {
		min-inline-size: 0;
		overflow: hidden;
		font: var(--type-ui-strong);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.layout {
		display: grid;
		align-content: start;
		gap: var(--sp-6);
		inline-size: 100%;
		max-inline-size: 1680px;
		margin-inline: auto;
		padding-block-end: var(--sp-8);
	}

	.primary {
		display: grid;
		align-content: start;
		gap: var(--sp-5);
		min-inline-size: 0;
	}

	.player {
		position: sticky;
		inset-block-start: calc(var(--topbar-h) + var(--safe-top));
		z-index: var(--z-raised);
		background: oklch(0% 0 0);
	}

	/* A phone on its side, or any low window: the player is nearly as tall as the screen, and stuck it
	   would leave the rest of the page forever under it. It scrolls with the page; full screen is a tap
	   away. */
	@media (orientation: landscape), (max-height: 400px) {
		.player {
			position: static;
		}
	}

	.details {
		min-inline-size: 0;
		display: grid;
		gap: 6px;
		padding-inline: var(--gutter);
	}

	.section {
		min-inline-size: 0;
		color: var(--course-ink);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	/* A finger's height, without moving the lines around it. */
	.section a {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		margin-block: -8px;
		padding-block: 8px;
		color: inherit;
		text-decoration: none;
	}

	@media (hover: hover) {
		.section a:hover {
			text-decoration: underline;
		}
	}

	.section :global(svg) {
		flex: none;
		inline-size: 12px;
		block-size: 12px;
	}

	.title {
		min-inline-size: 0;
		font: var(--type-title-l);
		letter-spacing: var(--track-title-l);
		text-wrap: balance;
	}

	/* In large text most names take a second line where the page is narrow. */
	@media (width < 600px) {
		:global(html[data-large-text]) .title.naming {
			min-block-size: calc(2 * 1.15em);
		}
	}

	.status {
		min-block-size: 1lh;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.steps {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-block-start: 8px;
	}

	/* Touch players carry previous and next on the video itself. */
	:global(:where(html[data-pointer='coarse'])) .steps {
		display: none;
	}

	.list {
		min-inline-size: 0;
		padding-inline: var(--gutter);
	}

	.list-skeleton {
		display: grid;
		gap: 6px;
		padding-block-start: 40px;
	}

	@media (width >= 600px) {
		.layout {
			padding: var(--sp-6) var(--sp-6) var(--sp-8);
		}

		.player {
			position: static;
			overflow: hidden;
			border-radius: var(--r-lg);
			box-shadow: var(--elev-2);
		}

		/* One left edge: the video's, its name's and the list's. */
		.details,
		.list {
			padding-inline: 0;
		}
	}

	@container (width >= 1000px) {
		.layout {
			grid-template-columns: minmax(0, 1fr) clamp(320px, 28cqi, 400px);
			align-items: start;
		}

		.list {
			position: sticky;
			inset-block-start: calc(var(--topbar-h) + var(--sp-6));
			display: grid;
			grid-template-rows: minmax(0, 1fr);
			max-block-size: calc(100dvh - var(--topbar-h) - var(--sp-6) * 2);
			--head-inset: 12px;
			padding: 16px 8px 8px;
			border-radius: var(--r-lg);
			background: var(--surface);
			box-shadow: var(--elev-1);
		}
	}

	/* The course is named only here: the bar grows. The recording's whole name is the page's heading. */
	:global(html[data-large-text]) .course-title {
		white-space: normal;
	}

	@media (width < 390px) {
		.course-title {
			white-space: normal;
		}
	}
</style>
