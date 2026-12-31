<script lang="ts">
	import { flushSync, untrack, type Snippet } from 'svelte';
	import { on } from 'svelte/events';
	import { rememberTabState, restoreTabRegion } from '#lib/shell/tabMemory.svelte.ts';
	import { addDays, type IsoDate } from '#lib/format/days.ts';
	import type { WallClock } from '#lib/format/rome.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { reducedMotion } from '#lib/ui/media.ts';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { clockTime, overflowLabel } from '../format.ts';
	import {
		cardBox,
		cardDensity,
		cardWidth,
		clampZoom,
		layoutDay,
		oddHourAlpha,
		openingMinute,
		pinchScroll,
		spanOf,
		shownHeights,
		STACK_STEP,
		stackBoxes,
		stackPiles,
		type CardBox,
		type Placement,
		type TimeSpan
	} from '../layout.ts';
	import { cardText } from '../measure.ts';
	import { weekendWeight } from '../weekColumns.ts';
	import { pinched } from '#lib/ui/viewport.ts';
	import { isAllDay, isInProgress, type CalendarEvent } from '../model.ts';
	import { eventSwatch, type CalendarColors } from '../palette.ts';
	import AllDayRow from './AllDayRow.svelte';
	import EventCard from './EventCard.svelte';
	import { pageSwipe } from './pageSwipe.ts';

	interface Props {
		/** The days on screen: one (day view) or seven (week view). */
		days: IsoDate[];
		byDay: ReadonlyMap<IsoDate, readonly CalendarEvent[]>;
		window: TimeSpan;
		now: WallClock;
		zoom: number;
		/** Phones: swipe to the previous or next page, which `onpage` then selects. */
		swipe?: boolean;
		/** Hour labels as "08" in a narrow gutter (phones), or "08:00". */
		narrow?: boolean;
		/** The day headers above each page's columns; they stay in view while the grid scrolls. */
		header?: Snippet<[IsoDate[]]>;
		/** Skeleton cards while the period has never loaded. */
		loading?: boolean;
		/** What an empty period offers, under its serif line. */
		empty?: Snippet;
		selectedId: string | null;
		/** The colours the user gave their calendars. */
		colors?: CalendarColors;
		/** Room the floating tab bar takes at the bottom, as a CSS length. */
		bottomInset?: string;
		/** Names the scrolling grid for screen readers: "Impegni: 26 ottobre – 1 novembre 2026". */
		label: string;
		onopen: (event: CalendarEvent, card: HTMLElement) => void;
		onpage?: (delta: -1 | 1) => void;
		/**
		 * A stack's "+N", where a week's column has no room for all its cards: list `events`, the
		 * pile under it (`stackOverflow`), with the focus to come back to `opener`.
		 */
		onmore?: (day: IsoDate, events: CalendarEvent[], opener: HTMLElement) => void;
		/** While swiping: how far, in pages, toward the next (positive) or previous one. */
		ondrag?: (fraction: number) => void;
	}

	let {
		days,
		byDay,
		window: span,
		now,
		zoom = $bindable(),
		swipe = false,
		narrow = false,
		header,
		loading = false,
		empty,
		selectedId,
		colors,
		bottomInset = '0px',
		label,
		onopen,
		onpage,
		onmore,
		ondrag
	}: Props = $props();

	const step = $derived(days.length);
	const pages = $derived(
		swipe ? [-1, 0, 1].map((offset) => days.map((day) => addDays(day, offset * step))) : [days]
	);
	const allDays = $derived(pages.flat());
	const layouts = $derived(
		new Map(allDays.map((day) => [day, layoutDay(byDay.get(day) ?? [])] as const))
	);
	/* All-day events sit in a row above the hours. */
	const allDay = $derived(
		new Map(allDays.map((day) => [day, (byDay.get(day) ?? []).filter(isAllDay)] as const))
	);
	const linesOf = (page: readonly IsoDate[]) =>
		Math.max(0, ...page.map((day) => allDay.get(day)?.length ?? 0));
	let dragX = $state(0);
	let settling = $state(false);
	/* As tall as the days shown need. While a finger brings a page beside them in, as tall as the
	   fullest of them all, so that they pass each other at one height; then it glides to the new days'. */
	const allDayMost = $derived(linesOf(allDays));
	const allDayLines = $derived(dragX !== 0 || settling ? allDayMost : linesOf(days));
	const hours = $derived(
		Array.from(
			{ length: Math.floor(span.end / 60) - Math.ceil(span.start / 60) + 1 },
			(_, index) => Math.ceil(span.start / 60) + index
		)
	);
	/*
	 * `zoom` is where the zoom is going; the grid draws `shownZoom`, which glides there, so a press
	 * of a zoom button or a turn of the wheel is a smooth change rather than a jump.
	 */
	let shownZoom = $state(untrack(() => zoom));
	const minutePx = $derived(shownZoom);
	const bodyHeight = $derived((span.end - span.start) * minutePx);
	const oddAlpha = $derived(oddHourAlpha(minutePx));
	const inset = $derived(step === 1 ? 2 : 1);
	/* Cards at a column's start stand off its edge, clear of the divider and the now marker. */
	const leadInset = $derived(step === 1 ? 8 : 4);
	const nowVisible = $derived(now.minutes >= span.start && now.minutes <= span.end);
	const isEmpty = $derived(!loading && days.every((day) => (byDay.get(day)?.length ?? 0) === 0));

	let scroller = $state<HTMLElement>();
	let viewportWidth = $state(0);
	let headHeight = $state(0);
	/** What a scrollbar that takes room takes of the grid's width. */
	let barWidth = $state(0);
	/** A finger has turned a page: before that what arrives takes its place at once. */
	let swiped = $state(false);

	/* Wider than a phone, an empty weekend's days take half a column each: the weekdays get the room. */
	const sharesWeek = (page: readonly IsoDate[]) => !narrow && page.length === 7;
	function weights(page: readonly IsoDate[]): number[] {
		if (!sharesWeek(page)) return page.map(() => 1);
		const weekend = weekendWeight(page, byDay);
		return [1, 1, 1, 1, 1, weekend, weekend];
	}
	const columns = $derived(
		new Map(
			pages.map((page) => {
				const shares = weights(page);
				const total = shares.reduce((sum, share) => sum + share, 0);
				return [
					page[0],
					{
						// The week's columns are the calendar's shared ones, which animate with the view.
						template: sharesWeek(page)
							? 'var(--wk-tracks)'
							: shares.map((share) => `minmax(0, ${share}fr)`).join(' '),
						widths: shares.map((share) => (viewportWidth * share) / total)
					}
				] as const;
			})
		)
	);

	const paging = pageSwipe({
		swipes: () => swipe,
		width: () => viewportWidth,
		draw: (x, moving) => {
			dragX = x;
			settling = moving;
			if (x !== 0) swiped = true;
		},
		drag: (fraction) => ondrag?.(fraction),
		page: (delta) => onpage?.(delta)
	});
	/* A swipe settles on its page, then the new days arrive: only then may the track recentre. */
	$effect.pre(() => {
		void days[0];
		untrack(paging.arrived);
	});

	/*
	 * Opens where the period's events are (see `openingMinute`), or at the top when the whole day
	 * nearly fits. The sources arrive one by one, so it follows them until the user scrolls or
	 * pages away from the period it opened on.
	 */
	const onScreen = $derived(days.flatMap((day) => byDay.get(day) ?? []));
	const openedOn = untrack(() => days[0]);
	let scrolledByUser = false;
	let quietUntil = 0;
	const savedScroll = restoreTabRegion('calendar');
	rememberTabState(
		'calendar-timeline',
		() => scrolledByUser,
		() => (scrolledByUser = true)
	);

	/** Scroll a grid this much taller than its viewport doesn't need: it opens at the top. */
	const FITS_SLACK = 150;
	/** Breathing room above the opening hour so its centred label isn't clipped by the sticky head. */
	const TOP_CLEARANCE = 12;

	function watchScroll(element: HTMLElement) {
		const remembered = savedScroll();
		if (remembered !== undefined) {
			scrolledByUser = true;
			element.scrollTop = remembered;
		}
		return on(
			element,
			'scroll',
			() => {
				if (performance.now() > quietUntil) scrolledByUser = true;
				// Scrolling by hand (anywhere but where the glide put it) lets go of the held point.
				if (hold && Math.abs(element.scrollTop - heldAt) > 1.5) hold = null;
			},
			{ passive: true }
		);
	}

	/*
	 * Another month's events, or a calendar shown again, can make the day start earlier or later: what
	 * is on screen stays there. The opening below, where it still follows the events, has the last word.
	 */
	let startedAt = untrack(() => span.start);
	let loadedOnce = untrack(() => !loading);
	let scrolledTo = 0;
	/* Read before the grid changes: a shorter one cuts the place off at its end. */
	$effect.pre(() => {
		void span.start;
		scrolledTo = untrack(() => scroller?.scrollTop ?? 0);
	});
	$effect(() => {
		const { start } = span;
		/* The first events move nothing: a place kept for the tab already counts them. */
		const first = !loadedOnce;
		if (!loading) loadedOnce = true;
		if (start === startedAt) return;
		const earlier = startedAt - start;
		startedAt = start;
		if (first || loading || !scroller) return;
		quietUntil = performance.now() + 200;
		scroller.scrollTop = scrolledTo + earlier * untrack(() => minutePx);
		/* A zoom on its way goes on from the same spot. */
		if (hold) hold.top += earlier * hold.zoom;
		heldAt = scroller.scrollTop;
	});

	/*
	 * Before the first paint, so the grid never shows at the top first; again in the next frame,
	 * where the page has laid the grid out in its frame after it attaches.
	 */
	$effect(() => {
		void onScreen;
		if (loading || !scroller || days[0] !== openedOn) return;
		const element = scroller;
		const open = () =>
			untrack(() => {
				if (!scrolledByUser) scrollTo(element);
			});
		open();
		const frame = requestAnimationFrame(open);
		return () => cancelAnimationFrame(frame);
	});

	function scrollTo(element: HTMLElement) {
		const grid = element.firstElementChild;
		const inset = grid ? parseFloat(getComputedStyle(grid).paddingBlockEnd) || 0 : 0;
		const head = element.querySelector<HTMLElement>('.page:not([inert]) > .head');
		const room = element.clientHeight - (head?.offsetHeight ?? 0) - inset;
		quietUntil = performance.now() + 200;
		if (bodyHeight - room <= FITS_SLACK) {
			element.scrollTop = 0;
			return;
		}
		const target = openingMinute({
			window: span,
			events: onScreen,
			today:
				days.includes(now.date) && nowVisible
					? { now: now.minutes, events: byDay.get(now.date) ?? [] }
					: null,
			visible: room / minutePx
		});
		let scroll = (target - span.start) * minutePx;
		if (scroll > 0) {
			scroll = Math.max(0, scroll - TOP_CLEARANCE);
			// Keep the nearest hour label whole rather than slicing it across the sticky head edge.
			const nearestHour = Math.round((span.start + scroll / minutePx) / 60) * 60;
			const hourPx = (nearestHour - span.start) * minutePx;
			if (Math.abs(scroll - hourPx) < 9) {
				scroll = Math.max(0, hourPx - TOP_CLEARANCE);
			}
			if (scroll < 16) scroll = 0;
		}
		element.scrollTop = scroll;
	}

	/*
	 * The first width is read at once, so that the cards are drawn for it from the first frame; the
	 * observer's first report can come later.
	 */
	function measure(element: HTMLElement) {
		/* Not `scroller`: this runs before it is bound, and its bar would be known a frame late. */
		const box = element.closest<HTMLElement>('.scroller');
		const readBar = () => {
			if (box) barWidth = box.offsetWidth - box.clientWidth;
		};
		readBar();
		viewportWidth = element.clientWidth;
		const observer = new ResizeObserver(([entry]) => {
			readBar();
			viewportWidth = entry.contentRect.width;
		});
		observer.observe(element);
		return () => observer.disconnect();
	}

	/*
	 * The first height is read at once: the observer's first report can come a frame after the head
	 * is painted, and the gutter would then shift down. Later heights (the next week's head) come
	 * from the observer, with no layout forced.
	 */
	function measureHead(element: HTMLElement) {
		if (headHeight === 0) headHeight = element.offsetHeight;
		const observer = new ResizeObserver(([entry]) => {
			headHeight = entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height;
		});
		observer.observe(element);
		return () => observer.disconnect();
	}

	/** The spot the zoom keeps still while it glides: where it was on screen, and the scroll it began at. */
	let hold: { focalY: number; zoom: number; top: number } | null = null;
	/** The scroll the glide last set: a scroll event that lands elsewhere was the person's. */
	let heldAt = 0;
	let glide = 0;

	/** Draws the grid at `value`, with the held spot (if any) where it was. */
	function show(value: number) {
		shownZoom = value;
		const element = scroller;
		if (!element || !hold) return;
		// The grid takes its new height before the scroll is set, or the scroll would be cut short.
		flushSync();
		const max = Math.max(0, (span.end - span.start) * value + headHeight - element.clientHeight);
		element.scrollTop = pinchScroll(hold.top, hold.focalY - headHeight, value / hold.zoom, max);
		heldAt = element.scrollTop;
	}

	/** Moves the drawn zoom toward `zoom`, closing most of the distance every 70 ms or so. */
	function follow() {
		cancelAnimationFrame(glide);
		if (reducedMotion.current) {
			show(zoom);
			hold = null;
			return;
		}
		let last = performance.now();
		const step = (now: number) => {
			const elapsed = Math.min(64, now - last);
			last = now;
			const target = zoom;
			const close = Math.abs(target - shownZoom) < target * 0.002;
			show(close ? target : shownZoom + (target - shownZoom) * (1 - Math.exp(-elapsed / 70)));
			if (close) hold = null;
			else glide = requestAnimationFrame(step);
		};
		glide = requestAnimationFrame(step);
	}

	/* A zoom set from outside (restored, or reset) glides too. */
	$effect(() => {
		const target = zoom;
		if (Math.abs(target - untrack(() => shownZoom)) > 1e-6) untrack(follow);
	});

	$effect(() => () => cancelAnimationFrame(glide));

	/** Zooms by `factor` around `focalY` (px from the scroller's top), keeping that spot still. */
	function zoomAround(factor: number, focalY: number) {
		if (!scroller) return;
		const next = clampZoom(zoom * factor);
		if (next === zoom) return;
		hold = { focalY, zoom: shownZoom, top: scroller.scrollTop };
		zoom = next;
		follow();
	}

	/** Zooms around the middle of the visible grid, as the zoom buttons and keys do. */
	export function zoomBy(factor: number) {
		if (!scroller) return;
		zoomAround(factor, headHeight + (scroller.clientHeight - headHeight) / 2);
	}

	/* Two fingers pinch the grid; Ctrl (⌘) with the wheel or a trackpad pinch does the same. */
	function gestures(element: HTMLElement) {
		let span0 = 0;
		/* Blocking touchmove would hold up every scroll: it listens only while two fingers are down. */
		let stopPinch: (() => void) | null = null;
		const distance = (touches: TouchList) => Math.abs(touches[1].clientY - touches[0].clientY);
		const focal = (touches: TouchList) =>
			(touches[0].clientY + touches[1].clientY) / 2 - element.getBoundingClientRect().top;
		const pinch = (event: TouchEvent) => {
			if (event.touches.length !== 2) return;
			event.preventDefault();
			const current = distance(event.touches);
			if (span0 > 8 && current > 8) zoomAround(current / span0, focal(event.touches));
			span0 = current;
		};
		const release = (event: TouchEvent) => {
			if (event.touches.length >= 2 || !stopPinch) return;
			stopPinch();
			stopPinch = null;
		};
		const offs = [
			on(
				element,
				'touchstart',
				(event) => {
					// The page's own enlargement first: two fingers make it smaller again.
					if (event.touches.length !== 2 || pinched()) return;
					span0 = distance(event.touches);
					stopPinch ??= on(element, 'touchmove', pinch, { passive: false });
				},
				{ passive: true }
			),
			on(element, 'touchend', release, { passive: true }),
			on(element, 'touchcancel', release, { passive: true }),
			() => stopPinch?.(),
			on(
				element,
				'wheel',
				(event) => {
					if (!event.ctrlKey && !event.metaKey) return;
					event.preventDefault();
					const delta = Math.max(-60, Math.min(60, event.deltaY));
					zoomAround(Math.exp(-delta * 0.004), event.clientY - element.getBoundingClientRect().top);
				},
				{ passive: false }
			)
		];
		return () => offs.forEach((off) => off());
	}

	function frame(
		placed: Placement<CalendarEvent>,
		columnWidth: number,
		stack: CardBox,
		itemIndex: number,
		/* How much of it a card or "+N" over it leaves in sight (see shownHeights). */
		shown: number
	) {
		if (stacks(placed, columnWidth)) {
			/* Overlapping cards too narrow for lanes are drawn one over the other (see stackBoxes). */
			const { top, height, hidden, more } = stack;
			const stepOffset = Math.min(
				stack.indent ?? placed.lane * STACK_STEP,
				Math.max(0, columnWidth - 34)
			);
			const start = leadInset + stepOffset;
			const width = Math.max(6, columnWidth - start - inset);
			return {
				top: `${top}px`,
				height: `${height}px`,
				left: `${start}px`,
				width: `max(6px, calc(100% - ${start + inset}px))`,
				widthPx: width,
				heightPx: height,
				stacked: placed.lane > 0 || itemIndex > 0,
				strip: shown < height,
				zIndex: 1 + itemIndex,
				density: cardDensity(width, height, cardText(placed.item)),
				hidden: hidden === true,
				more
			};
		}
		const { top, height } = cardBox(placed, span.start, minutePx);
		const start = placed.x === 0 ? leadInset : inset;
		const width = cardWidth(columnWidth, placed.width, start + inset);
		return {
			top: `${top}px`,
			height: `${height}px`,
			left: `calc(${placed.x * 100}% + ${start}px)`,
			width: `max(6px, calc(${placed.width * 100}% - ${start + inset}px))`,
			widthPx: width,
			heightPx: height,
			stacked: false,
			strip: false,
			zIndex: undefined,
			density: cardDensity(width, height, cardText(placed.item)),
			hidden: false,
			more: undefined
		};
	}

	/* The width from which a "+N" also says "altri". */
	const MORE_WORD = 72;

	/*
	 * Overlapping cards too narrow for lanes (under 46 px each) are drawn one over the other, in
	 * the week and in the day alike.
	 */
	const stacks = (placed: Placement<CalendarEvent>, columnWidth: number) =>
		placed.width < 1 && columnWidth > 0 && columnWidth * placed.width < 46;

	/* The events behind each "+N": the ones it counts, and the pile it lists; and each card's "+N". */
	function pilesOf(
		dayItems: readonly Placement<CalendarEvent>[],
		boxes: readonly CardBox[],
		width: number
	) {
		const { piles, groups } = stackPiles(dayItems, boxes, (plus) => stacks(dayItems[plus], width));
		const events = (indices: number[]) => indices.map((other) => dayItems[other].item);
		/* Each "+N"'s pile, worked out once for it and every card of its stack. */
		const lists = new Map(
			[...piles].map(([plus, { counted, listed }]) => {
				const shown = events(listed);
				return [
					plus,
					{
						counted: events(counted),
						listed: shown,
						ids: new Map(shown.map((item, at) => [item.id, at]))
					}
				];
			})
		);
		return { lists, groups };
	}

	/*
	 * Plausible blocks for the skeleton, the same on every visit, in minutes after the top of the
	 * grid rather than at a time of day: the window can still grow while sources arrive, and a
	 * placeholder that moved with it would count as a layout shift.
	 */
	const skeletonBlocks = [
		[90, 210],
		[360, 480],
		[30, 150],
		[150, 270],
		[390, 510]
	] as const;
</script>

<div
	class={['timeline', { narrow }]}
	style:--minute-px={minutePx}
	style:--odd-alpha={oddAlpha}
	style:--body-h="{bodyHeight}px"
	style:--head-h="{headHeight}px"
	style:--bar-w="{barWidth}px"
	style:--bottom-inset={bottomInset}
>
	<div
		class="scroller"
		data-tab-scroll="calendar"
		tabindex="-1"
		role="region"
		aria-label={label}
		bind:this={scroller}
		{@attach gestures}
		{@attach watchScroll}
	>
		<div class="grid">
			<div class="gutter" aria-hidden="true">
				{#if header || allDayMost > 0}<div class="gutter-head"></div>{/if}
				<div class="labels">
					<!-- By place, not by hour: an event before eight, once loaded, makes the day start earlier, and
					     the labels then change their text and stay where they are. -->
					{#each hours as hour, place (place)}
						{#if hour * 60 < span.end}
							<span
								class={['label', { odd: hour % 2 === 1, top: hour * 60 <= span.start }]}
								style:top="{Math.max(0, (hour * 60 - span.start) * minutePx)}px"
							>
								{narrow ? String(hour % 24).padStart(2, '0') : clockTime((hour % 24) * 60)}
							</span>
						{/if}
					{/each}
				</div>
			</div>
			<div class="viewport" {@attach measure} {@attach paging.attach}>
				<div
					class={['track', { settling, swiping: swipe, resting: dragX === 0 && !settling }]}
					style:--pages={pages.length}
					style:--drag="{dragX}px"
				>
					{#each pages as page (page[0])}
						{@const current = page[0] === days[0]}
						{@const grid = columns.get(page[0])}
						<div
							class="page"
							style:--cols={page.length}
							style:--day-cols={grid?.template}
							inert={!current}
							aria-hidden={!current}
						>
							{#if header || allDayMost > 0}
								<div class="head" {@attach current ? measureHead : undefined}>
									{#if header}{@render header(page)}{/if}
									{#if allDayMost > 0}
										<AllDayRow
											glides={swiped}
											days={page}
											byDay={allDay}
											lines={allDayLines}
											{loading}
											{colors}
											{selectedId}
											{onopen}
										/>
									{/if}
								</div>
							{/if}
							<div class="body">
								{#each hours as hour, place (place)}
									<span
										class={['hour', { odd: hour % 2 === 1 }]}
										style:top="{(hour * 60 - span.start) * minutePx}px"
									></span>
								{/each}
								{#if nowVisible && !loading && page.includes(now.date)}
									<span
										class="now"
										style:top="{(now.minutes - span.start) * minutePx}px"
										role="img"
										aria-label={m.ui_now_at({ time: clockTime(now.minutes) })}
									></span>
								{/if}
								<div class="columns">
									{#each page as day, index (day)}
										<div class={['column', { first: index === 0 }]}>
											{#if loading}
												{@const block = skeletonBlocks[(index + (page.length === 1 ? 1 : 0)) % 5]}
												{#if index < 5 || page.length === 1}
													<span
														class="skeleton"
														style:top="{block[0] * minutePx}px"
														style:height="{(block[1] - block[0]) * minutePx}px"
													>
														<Skeleton height="100%" radius="8px" />
													</span>
												{/if}
											{:else}
												{@const dayItems = layouts.get(day) ?? []}
												{@const width = grid?.widths[index] ?? 0}
												{@const boxes = stackBoxes(dayItems, span.start, minutePx)}
												{@const shown = shownHeights(boxes)}
												{@const stacked = pilesOf(dayItems, boxes, width)}
												{@const last = index === page.length - 1}
												{#each dayItems as placed, itemIndex (placed.item.id)}
													{@const geometry = frame(
														placed,
														width,
														boxes[itemIndex],
														itemIndex,
														shown[itemIndex]
													)}
													{@const group = stacked.groups[itemIndex]}
													{@const pile = stacked.lists.get(
														geometry.more ? itemIndex : (group ?? -1)
													)}
													<!-- A "+N" lists its own pile; any other card of a pile with one opens that list. -->
													{#if geometry.more && pile}
														<!-- The stack's last place: the cards with no room left, counted. -->
														{@const swatch = eventSwatch(
															placed.item,
															isInProgress(placed.item, now.date, now.minutes),
															colors
														)}
														<button
															type="button"
															class="more calendar-swatch"
															style:--sw-h={swatch.hue}
															style:--sw-c={swatch.chroma}
															style:top={geometry.top}
															style:height={geometry.height}
															style:left={last ? 'auto' : geometry.left}
															style:right={last ? `${inset}px` : undefined}
															style:width={geometry.width}
															data-pile={pile.listed[0]?.id}
															aria-haspopup="dialog"
															aria-label={overflowLabel(geometry.more, spanOf(pile.counted))}
															onclick={(click) => onmore?.(day, pile.listed, click.currentTarget)}
														>
															{geometry.widthPx >= MORE_WORD
																? m.calendar_more_events_short({ count: geometry.more })
																: m.calendar_more_events({ count: geometry.more })}
														</button>
													{:else if !geometry.hidden}
														<EventCard
															event={placed.item}
															density={geometry.density}
															inProgress={isInProgress(placed.item, now.date, now.minutes)}
															selected={placed.item.id === selectedId}
															{colors}
															widthPx={geometry.widthPx}
															heightPx={geometry.heightPx}
															top={geometry.top}
															height={geometry.height}
															left={geometry.left}
															width={geometry.width}
															stacked={geometry.stacked}
															strip={geometry.strip}
															zIndex={geometry.zIndex}
															group={pile && {
																position: (pile.ids.get(placed.item.id) ?? 0) + 1,
																count: pile.listed.length
															}}
															onopen={pile ? (_, card) => onmore?.(day, pile.listed, card) : onopen}
														/>
													{/if}
												{/each}
											{/if}
										</div>
									{/each}
								</div>
								{#if current && isEmpty}
									<div class="empty-wrap">
										<div class="empty">
											<p>{step === 1 ? m.calendar_free_day() : m.calendar_free_week()}</p>
											{#if empty}{@render empty()}{/if}
										</div>
									</div>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			</div>
		</div>
	</div>
</div>

<style>
	.timeline {
		--gutter-w: var(--timeline-label-w, 56px);
		position: relative;
		display: flex;
		flex-direction: column;
		min-block-size: 0;
		flex: 1;
	}

	.narrow {
		--gutter-w: 38px;
	}

	.scroller {
		flex: 1;
		min-block-size: 0;
		overflow-y: auto;
		overscroll-behavior-y: contain;
		/*
		 * Its place is the script's to keep. The all-day events come a moment after the hours have opened
		 * and make the days' head taller: the browser, holding the hours still, scrolled on by as much and
		 * put them behind that head, the line of the time now with them (seen in Chromium).
		 */
		overflow-anchor: none;
		scrollbar-gutter: stable;
		scrollbar-width: thin;
	}

	.narrow .scroller {
		scrollbar-width: none;
	}
	/* Safari and Chrome before 121. */
	.narrow .scroller::-webkit-scrollbar {
		display: none;
	}

	/*
	 * In a window lower than the calendar's least height (CalendarView), which is more with large text, the
	 * page scrolls on from there.
	 */
	@media (height < 396px) {
		.narrow .scroller {
			overscroll-behavior-y: auto;
		}
	}
	:global(html[data-large-text]) .narrow .scroller {
		overscroll-behavior-y: auto;
	}

	/*
	 * In a window too low for the shell's bars (AppShell): all of it but a strip, where a finger can
	 * scroll the page on to the tab bar, and the days' names scroll away with the hours.
	 */
	:global(html[data-bars-unpinned]) .narrow .scroller {
		flex: none;
		block-size: calc(100dvh - var(--control-h));
		overscroll-behavior-y: auto;
	}

	:global(html[data-bars-unpinned]) .narrow .head {
		position: relative;
	}

	/* A finger held on a card would select its text on an iPhone, and held beside one, the nearest text. */
	.grid {
		display: grid;
		grid-template-columns: var(--gutter-w) minmax(0, 1fr);
		/* The page's margin at its end, of which the scrollbar takes its part. */
		padding-inline-end: max(0px, var(--timeline-end, var(--gutter)) - var(--bar-w, 0px));
		padding-block-end: calc(16px + var(--bottom-inset));
		user-select: none;
	}

	.gutter {
		position: relative;
	}

	.gutter-head {
		position: sticky;
		inset-block-start: 0;
		z-index: 3;
		block-size: var(--head-h);
		background: var(--calendar-bg, var(--bg));
	}

	.labels {
		position: relative;
		block-size: var(--body-h);
	}

	.label {
		position: absolute;
		inset-inline: 0 8px;
		color: var(--text-muted);
		font: 500 0.6875rem / 1 var(--font-ui);
		font-variant-numeric: tabular-nums;
		text-align: end;
		transform: translateY(-50%);
	}

	.label.top {
		transform: none;
	}

	.narrow .label {
		inset-inline-end: 6px;
	}

	.label.odd {
		opacity: var(--odd-alpha);
	}

	/*
	 * As tall as its own days, never stretched to the hours beside it: their head follows this one's
	 * height a moment later (`measureHead`, first in whole pixels), and this would then change size
	 * while sizes are being told, which the browser reports as an error (large text: 83.5 px, not 84).
	 */
	.viewport {
		position: relative;
		align-self: start;
		min-inline-size: 0;
		overflow-x: clip;
		touch-action: var(--touch-swipe);
	}

	.track {
		display: grid;
		grid-template-columns: repeat(var(--pages), 100%);
		transform: translateX(calc(var(--drag) - (var(--pages) - 1) / 2 * 100%));
	}

	.track.swiping {
		will-change: transform;
	}

	.track.settling {
		transition: transform var(--dur-slow) var(--ease-out-expo);
	}

	/* A "+N" widened by large text stays in its page: the next or last week's don't spill in. */
	.page {
		min-inline-size: 0;
		overflow-x: clip;
	}

	.head {
		position: sticky;
		inset-block-start: 0;
		z-index: 5;
		background: var(--calendar-bg, var(--bg));
	}

	.body {
		position: relative;
		z-index: 1;
		isolation: isolate;
		block-size: var(--body-h);
	}

	/* Safari 15 has no `clip`: the last week's or day's cards lay over the hours. Not `hidden`, which
	   would hold the day heads. Cut at its foot too, a page needs room for the closing hour's line and
	   for the focus ring of a last event. */
	@supports not (overflow: clip) {
		.viewport,
		.page {
			contain: paint;
		}

		.viewport {
			margin-block-end: -3px;
		}

		.page {
			padding-block-end: 3px;
		}

		/* A box that contains its paint can still be scrolled there, and whatever brought a day into view
		   moved the week from under its toolbar. Until a swipe the other pages lie over this one, unseen:
		   there is nothing beside it to scroll to. */
		.track.resting .page[aria-hidden='true'] {
			visibility: hidden;
			transform: translateX(100%);
		}

		.track.resting .page[aria-hidden='true']:last-child {
			transform: translateX(-100%);
		}
	}

	/*
	 * The grid's hairlines are borders: a 1px box at a fractional position (a zoomed page, a scaled
	 * display) can round away to nothing, a border is always at least one device pixel.
	 */
	.hour {
		position: absolute;
		inset-inline: 0;
		block-size: 0;
		border-block-start: 1px solid var(--hairline);
	}

	.hour.odd {
		opacity: var(--odd-alpha);
	}

	.columns {
		position: absolute;
		inset: 0;
		display: grid;
		grid-template-columns: var(--day-cols, repeat(var(--cols), minmax(0, 1fr)));
	}

	.column {
		position: relative;
		min-inline-size: 0;
	}

	.column:not(.first)::before {
		content: '';
		position: absolute;
		inset-block: 0;
		inset-inline-start: 0;
		border-inline-start: 1px solid var(--hairline);
		pointer-events: none;
	}

	.skeleton {
		position: absolute;
		inset-inline: 2px;
		display: flex;
	}

	.skeleton > :global(*) {
		flex: 1;
	}

	/* Match Android's marker at the grid edge, with the line behind event cards. */
	.now {
		position: absolute;
		inset-inline: 0;
		pointer-events: none;
	}

	.now::before,
	.now::after {
		content: '';
		position: absolute;
		background: var(--accent);
	}

	.now::before {
		inset-inline: 4px 0;
		inset-block-start: -1px;
		block-size: 2px;
	}

	.now::after {
		inset-inline-start: 0;
		inset-block-start: -4px;
		z-index: 4;
		inline-size: 8px;
		block-size: 8px;
		border-radius: 50%;
	}

	.empty-wrap {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.empty {
		/* How much of the page's colour the middle of the veil keeps, so the grid lines don't cross the text. */
		--veil: 100%;
		position: sticky;
		inset-block-start: calc(var(--head-h) + 30%);
		display: grid;
		justify-items: center;
		gap: 12px;
		padding: 24px 16px;
		text-align: center;
	}

	/*
	 * The veil: the page's colour at its middle, fading to nothing at its edge, behind the words and
	 * the button under them (it is centred on both, or on the words alone where there is no button).
	 */
	.empty {
		/* Its own stacking context, so the veil sits behind the words and above the lines. */
		isolation: isolate;
	}

	.empty::before {
		content: '';
		position: absolute;
		z-index: -1;
		inset-block-start: 50%;
		/* As wide as the page, the gradient keeping its own size: a wider box let Safari 15 scroll the page. */
		inset-inline: 0;
		block-size: 200px;
		transform: translateY(-50%);
		/*
		 * Whole over the words and the button, then a short fade (about 96 px across, 37 px up and down).
		 * The lines are only about 20 brightness levels above the page, so any fade shows them in steps of
		 * one level, and the longer the fade, the wider each step: about 5 px here, where fades of 118 px
		 * and 260 px made them 6 and 18 px wide and the bands came back. So the veil is made smaller, not
		 * softer: shrink the gradient, and move the first stop out to keep the fade this long.
		 */
		background: radial-gradient(
			260px 100px at center,
			color-mix(in oklch, var(--calendar-bg, var(--bg)) var(--veil), transparent) 0%,
			color-mix(in oklch, var(--calendar-bg, var(--bg)) var(--veil), transparent) 63%,
			color-mix(in oklch, var(--calendar-bg, var(--bg)) calc(var(--veil) * 0.85), transparent) 72%,
			color-mix(in oklch, var(--calendar-bg, var(--bg)) calc(var(--veil) * 0.5), transparent) 81%,
			color-mix(in oklch, var(--calendar-bg, var(--bg)) calc(var(--veil) * 0.15), transparent) 91%,
			oklch(from var(--calendar-bg, var(--bg)) l c h / 0) 100%
		);
		pointer-events: none;
	}

	.empty > :global(*) {
		position: relative;
	}

	.empty p {
		color: var(--text-muted);
		font: 400 1.375rem / 1.25 var(--font-display);
		letter-spacing: -0.01em;
	}

	.empty :global(*) {
		pointer-events: auto;
	}

	@media (prefers-reduced-motion: reduce) {
		.track.settling {
			transition-duration: 120ms;
		}
	}

	/*
	 * A stack's "+N": its last place, drawn as the cards over it are, in its own event's colour
	 * (a shade stronger), with the count where their names are.
	 */
	.more {
		position: absolute;
		display: flex;
		align-items: center;
		/*
		 * Large text widens it past its column rather than cutting the count; over every card, of the
		 * next column too (none of its own stack is ever drawn across it).
		 */
		z-index: 500;
		min-inline-size: max-content;
		padding-inline: 7px 4px;
		border-radius: 6px;
		background: var(--sw-container-hover);
		box-shadow:
			inset 3px 0 0 var(--sw-accent),
			-1px -1px 0 var(--calendar-bg, var(--bg)),
			0 2px 8px oklch(0 0 0 / 0.35);
		color: var(--sw-ink);
		font: 600 0.75rem / 1 var(--font-ui);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		cursor: pointer;
		touch-action: var(--touch-swipe);
	}

	@media (hover: hover) {
		.more:hover {
			background: var(--sw-container-selected);
		}
	}

	.more:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 1px;
		z-index: 501;
	}

	/* As large as the hours' column holds on one line. */
	:global(html[data-large-text]) .label {
		font-size: min(0.6875rem, 17px);
		white-space: nowrap;
	}
</style>
