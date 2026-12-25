<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { on } from 'svelte/events';
	import {
		firstOfMonth,
		monthGridCells,
		monthOf,
		monthWeeks,
		stepByKey,
		type IsoDate,
		type YearMonth
	} from '#lib/format/days.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { reducedMotion } from '#lib/ui/media.ts';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { pinched } from '#lib/ui/viewport.ts';
	import { busyLevel } from '../busy.ts';
	import {
		clockTime,
		displayTitle,
		fullDate,
		monthYear,
		weekdayNarrow,
		weekdayShort
	} from '../format.ts';
	import { compactLabel, isAllDay, type CalendarEvent } from '../model.ts';
	import { eventSwatch, type CalendarColors } from '../palette.ts';

	interface Props {
		month: YearMonth;
		byDay: ReadonlyMap<IsoDate, readonly CalendarEvent[]>;
		selected: IsoDate;
		today: IsoDate;
		/** compact: Android's heat map of square days; wide: whole weeks with the events listed. */
		variant: 'compact' | 'wide';
		loading?: boolean;
		/** The colours the user gave their calendars. */
		colors?: CalendarColors;
		/** Wide: the weekday names above the grid, which the week's head draws and animates. */
		heads?: Snippet;
		onselect: (date: IsoDate) => void;
		onopen?: (event: CalendarEvent, chip: HTMLElement) => void;
		/** Wide: a busy day's "+N", which lists the day's events; without it, it selects the day. */
		onmore?: (day: IsoDate, opener: HTMLElement) => void;
		/** Pages to the next (+1) or previous (-1) month on horizontal touch swipe. */
		onstep?: (delta: 1 | -1) => void;
	}

	let {
		month,
		byDay,
		selected,
		today,
		variant,
		loading = false,
		colors,
		heads,
		onselect,
		onopen,
		onmore,
		onstep
	}: Props = $props();

	const wide = $derived(variant === 'wide');
	const weeks = $derived(wide ? monthWeeks(month) : chunk(monthGridCells(month)));
	const header = $derived(monthWeeks(month)[0]);
	let grid = $state<HTMLElement>();
	let stage = $state<HTMLElement>();
	let cellHeight = $state(0);

	/* Lines of events a wide cell has room for, under its day number. */
	const lines = $derived(Math.max(0, Math.floor((cellHeight - 40) / 22)));

	function chunk(cells: (IsoDate | null)[]): (IsoDate | null)[][] {
		return Array.from({ length: Math.ceil(cells.length / 7) }, (_, index) =>
			cells.slice(index * 7, index * 7 + 7)
		);
	}

	function events(day: IsoDate): readonly CalendarEvent[] {
		return byDay.get(day) ?? [];
	}

	function label(day: IsoDate): string {
		const list = events(day);
		const parts = [
			m.calendar_day_label({
				date: fullDate(day),
				events:
					list.length === 0
						? m.calendar_no_events()
						: m.calendar_event_count({ count: list.length })
			})
		];
		if (list.some((event) => event.source === 'exam')) parts.push(m.calendar_has_exam());
		if (day === today) parts.push(m.calendar_today_suffix());
		return parts.join(', ');
	}

	/* The focused day is the selected one when it is in this month, else the 1st. */
	const focusable = $derived(monthOf(selected) === month ? selected : firstOfMonth(month));

	async function keydown(event: KeyboardEvent, day: IsoDate) {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			onselect(day);
			return;
		}
		/* Up and down page through the months there, as the wheel does: the calendar handles them. */
		if (wide && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) return;
		const next = stepByKey(day, event.key);
		if (next === null) return;
		event.preventDefault();
		onselect(next);
		await tick();
		grid?.querySelector<HTMLElement>(`[data-date="${next}"]`)?.focus();
	}

	/*
	 * Changing month scrolls: the grid that was there is copied just before the new one replaces it,
	 * and both move up/down on wheel/keys (wide) or left/right on horizontal touch swipe (phones & tablets).
	 */
	let shown: YearMonth | undefined;
	let leaving: { copy: HTMLElement; direction: 1 | -1; axis: 'x' | 'y' } | undefined;
	let scrolling: Animation[] = [];
	let nextAxis: 'x' | 'y' = 'y';
	let dragX = $state(0);

	function finishScroll() {
		scrolling.forEach((animation) => animation.cancel());
		scrolling = [];
		leaving?.copy.remove();
		leaving = undefined;
		stage?.classList.remove('scrolling');
	}

	$effect.pre(() => {
		const current = month;
		const previous = shown;
		shown = current;
		const axis = nextAxis;
		nextAxis = 'y';
		if (
			(!wide && axis !== 'x') ||
			previous === undefined ||
			previous === current ||
			!grid ||
			reducedMotion.current
		)
			return;
		finishScroll();
		const copy = grid.cloneNode(true) as HTMLElement;
		copy.setAttribute('inert', '');
		copy.setAttribute('aria-hidden', 'true');
		copy.classList.add('leaving');
		leaving = { copy, direction: current > previous ? 1 : -1, axis };
	});

	$effect(() => {
		void month;
		if (!leaving || !grid || !stage) return;
		const { copy, direction, axis } = leaving;
		stage.classList.add('scrolling');
		// The outgoing month is a copy outside Svelte's tree, removed when the scroll ends.
		// eslint-disable-next-line svelte/no-dom-manipulating
		stage.append(copy);
		const duration = axis === 'x' ? 320 : 420;
		const timing = {
			duration,
			easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
			fill: 'both'
		} as const;
		const move = axis === 'x' ? 'translateX' : 'translateY';
		// The outline fades on a gentler curve than the scroll, so the fade can be seen.
		const fade = { duration, easing: 'ease-in-out', fill: 'both' } as const;
		scrolling = [
			grid.animate(
				[{ transform: `${move}(${direction * 100}%)` }, { transform: `${move}(0)` }],
				timing
			),
			copy.animate(
				[{ transform: `${move}(0)` }, { transform: `${move}(${-direction * 100}%)` }],
				timing
			),
			grid.animate([{ '--edge': 0 }, { '--edge': 1 }], fade),
			copy.animate([{ '--edge': 1 }, { '--edge': 0 }], fade)
		];
		scrolling[0].finished.then(finishScroll, () => {});
	});

	/* Horizontal touch swipe on phones and tablets pages left/right between months. */
	function swipeMonth(element: HTMLElement) {
		let start: { x: number; y: number; t: number; id: number } | null = null;
		let horizontal = false;
		const down = (event: PointerEvent) => {
			if (!onstep || event.pointerType === 'mouse' || !event.isPrimary || pinched()) return;
			start = { x: event.clientX, y: event.clientY, t: event.timeStamp, id: event.pointerId };
			horizontal = false;
		};
		const move = (event: PointerEvent) => {
			if (!start || event.pointerId !== start.id) return;
			const dx = event.clientX - start.x;
			const dy = event.clientY - start.y;
			if (!horizontal) {
				if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
					start = null;
					return;
				}
				if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
					horizontal = true;
					element.setPointerCapture(event.pointerId);
				} else return;
			}
			dragX = Math.max(-96, Math.min(96, dx * 0.4));
		};
		const up = (event: PointerEvent) => {
			if (!start || event.pointerId !== start.id) return;
			const dx = event.clientX - start.x;
			const velocity = dx / Math.max(1, event.timeStamp - start.t);
			start = null;
			dragX = 0;
			if (!horizontal) return;
			horizontal = false;
			const threshold = Math.min(72, element.clientWidth * 0.18);
			if (event.type === 'pointerup' && (Math.abs(dx) > threshold || Math.abs(velocity) > 0.38)) {
				nextAxis = 'x';
				onstep?.(dx < 0 ? 1 : -1);
			}
		};
		const offs = [
			on(element, 'pointerdown', down),
			on(element, 'pointermove', move),
			on(element, 'pointerup', up),
			on(element, 'pointercancel', up)
		];
		return () => offs.forEach((off) => off());
	}

	function measure(element: HTMLElement) {
		const observer = new ResizeObserver(([entry]) => {
			cellHeight = entry.contentRect.height;
		});
		observer.observe(element);
		return () => observer.disconnect();
	}

	function chipClick(event: MouseEvent, item: CalendarEvent) {
		event.stopPropagation();
		if (event.currentTarget instanceof HTMLElement) onopen?.(item, event.currentTarget);
	}
</script>

<div class={['month', variant]}>
	{#if wide && heads}
		{@render heads()}
	{:else}
		<div class="weekdays" aria-hidden="true">
			{#each header as day (day)}
				<span>{wide ? weekdayShort(day) : weekdayNarrow(day)}</span>
			{/each}
		</div>
	{/if}
	<div class={['stage', { dragging: dragX !== 0 }]} bind:this={stage} {@attach swipeMonth}>
		<div
			class="grid"
			role="grid"
			aria-label={m.calendar_month_label({ month: monthYear(firstOfMonth(month)) })}
			aria-busy={loading}
			style:transform={dragX !== 0 ? `translateX(${dragX}px)` : undefined}
			bind:this={grid}
			style:--rows={weeks.length}
		>
			{#each weeks as week, row (row)}
				<div class="week" role="row">
					{#each week as day, column (day ?? `blank-${row}-${column}`)}
						{#if day === null}
							<span class="blank" role="gridcell"></span>
						{:else}
							{@const list = events(day)}
							{@const level = loading ? 0 : busyLevel(list)}
							{@const exam = list.some((event) => event.source === 'exam')}
							<div
								class={[
									'cell',
									`l${level}`,
									{
										outside: monthOf(day) !== month,
										today: day === today,
										selected: day === selected
									}
								]}
								role="gridcell"
								aria-selected={day === selected}
								{@attach wide && row === 0 && column === 0 ? measure : undefined}
							>
								<button
									type="button"
									class="day"
									data-date={day}
									tabindex={day === focusable ? 0 : -1}
									aria-label={label(day)}
									aria-current={day === today ? 'date' : undefined}
									onclick={() => onselect(day)}
									onkeydown={(event) => keydown(event, day)}
								>
									<span class="number">{Number(day.slice(8))}</span>
								</button>
								{#if exam && !loading}<span class="exam" aria-hidden="true"></span>{/if}
								{#if wide}
									{#if loading}
										{#if (row + column) % 3 === 0 && lines > 0}
											<span class="chip-skeleton"><Skeleton variant="text" width="80%" /></span>
										{/if}
									{:else if list.length > 0 && lines > 0}
										{@const fits = list.length <= lines ? list.length : lines - 1}
										<ul class="chips" aria-hidden="true">
											{#if fits > 0}
												{#each list.slice(0, fits) as item (item.id)}
													{@const swatch = eventSwatch(item, false, colors)}
													{@const allDay = isAllDay(item)}
													<li>
														<button
															type="button"
															class={[
																'chip',
																'calendar-swatch',
																{ cancelled: item.cancelled, 'all-day': allDay }
															]}
															style:--sw-h={swatch.hue}
															style:--sw-c={swatch.chroma}
															tabindex={-1}
															data-event={item.id}
															onclick={(event) => chipClick(event, item)}
														>
															<span class="bar"></span>
															{#if !allDay}<span class="time">{clockTime(item.start)}</span>{/if}
															<span class="name" lang="it">{displayTitle(item)}</span>
															<span class="short">{compactLabel(item)}</span>
														</button>
													</li>
												{/each}
												{#if fits < list.length}
													<li>
														<button
															type="button"
															class="more"
															tabindex={-1}
															data-pile={list[0]?.id}
															aria-haspopup={onmore ? 'dialog' : undefined}
															aria-label={m.calendar_more_events_short({
																count: list.length - fits
															})}
															onclick={(click) =>
																onmore ? onmore(day, click.currentTarget) : onselect(day)}
														>
															{m.calendar_more_events({ count: list.length - fits })}
														</button>
													</li>
												{/if}
											{:else}
												<li>
													<button
														type="button"
														class="summary-dots"
														tabindex={-1}
														aria-label={m.calendar_event_count({ count: list.length })}
														onclick={() => onselect(day)}
													>
														<span class="dots">
															{#each list.slice(0, 4) as item (item.id)}
																{@const swatch = eventSwatch(item, false, colors)}
																<span
																	class="dot calendar-swatch"
																	style:--sw-h={swatch.hue}
																	style:--sw-c={swatch.chroma}
																></span>
															{/each}
														</span>
														<span class="dot-count">{list.length}</span>
													</button>
												</li>
											{/if}
										</ul>
									{/if}
								{/if}
							</div>
						{/if}
					{/each}
				</div>
			{/each}
		</div>
	</div>
</div>

<style>
	.month {
		--heat: var(--accent);
		display: grid;
		gap: 6px;
		min-block-size: 0;
	}

	.stage {
		position: relative;
		min-block-size: 0;
		touch-action: var(--touch-swipe);
	}

	/* While two months pass each other, the stage shows only what is inside it. */
	.stage:global(.scrolling),
	.stage.dragging {
		overflow: clip;
	}

	.wide .stage > .grid {
		block-size: 100%;
	}

	.grid.leaving {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.weekdays,
	.week {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 4px;
	}

	.weekdays span {
		color: var(--text-muted);
		font: var(--type-overline);
		font-size: 0.6875rem;
		letter-spacing: var(--track-overline);
		text-align: center;
		text-transform: uppercase;
	}

	/* A finger held on an event would select its text on an iPhone, and held beside one, the nearest text. */
	.grid {
		display: grid;
		gap: 4px;
		user-select: none;
	}

	.cell {
		position: relative;
		display: grid;
		min-inline-size: 0;
		border-radius: 8px;
		background: var(--surface-sunken);
		color: var(--text);
		transition: background-color var(--dur-base) var(--ease-out);
	}

	/* Android's busyness scale: the accent mixed into the neutral fill, a quarter at a time. */
	.l1 {
		background: color-mix(in oklch, var(--heat) 25%, var(--track));
	}

	.l2 {
		background: color-mix(in oklch, var(--heat) 50%, var(--track));
	}

	/* A little over three quarters: the white day number keeps 4.5:1 in every palette. */
	.l3 {
		background: color-mix(in oklch, var(--heat) 80%, var(--track));
		color: var(--on-accent);
	}

	.l4 {
		background: var(--heat);
		color: var(--on-accent);
	}

	.compact .cell {
		aspect-ratio: 1 / 1.05;
		/* The least height is the number's; it must not widen the square through the ratio. */
		max-inline-size: 100%;
		min-block-size: 0.8125rem;
	}

	/* Placed, as Safari 15.5 and 17.5 stretch no row to a height that comes from a ratio. */
	.compact .day {
		position: absolute;
		inset: 0;
	}

	.day {
		display: grid;
		place-items: center;
		inline-size: 100%;
		block-size: 100%;
		border-radius: inherit;
		color: inherit;
		font: 500 0.8125rem / 1 var(--font-ui);
		font-variant-numeric: tabular-nums;
		cursor: pointer;
		touch-action: var(--touch-swipe);
	}

	.today .day {
		font-weight: 700;
	}

	.cell::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		pointer-events: none;
	}

	.today::after {
		box-shadow: inset 0 0 0 1.5px color-mix(in oklch, var(--accent-text) 70%, transparent);
	}

	.selected::after {
		box-shadow: inset 0 0 0 2px var(--accent-text);
	}

	.l3.selected::after,
	.l4.selected::after {
		box-shadow:
			inset 0 0 0 2px var(--accent-text),
			inset 0 0 0 4px var(--surface);
	}

	.exam {
		position: absolute;
		inset-block-start: 4px;
		inset-inline-end: 4px;
		inline-size: 6px;
		block-size: 6px;
		border-radius: 50%;
		background: var(--danger-solid);
		box-shadow: 0 0 0 1.5px var(--surface);
		pointer-events: none;
	}

	.day:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	@media (hover: hover) {
		.compact .cell:not(.selected):hover {
			filter: brightness(0.97);
		}
	}

	/* Wide: a quieter tint, so the listed events stay legible on the busiest days. */
	.wide {
		block-size: 100%;
		grid-template-rows: auto minmax(0, 1fr);
	}

	.wide .weekdays span {
		padding-block-end: 2px;
	}

	.wide .grid {
		grid-template-rows: repeat(var(--rows), minmax(0, 1fr));
	}

	/* The same columns as the head above and the timeline: Saturday and Sunday narrow when empty. */
	.wide .week {
		grid-template-columns: var(--wk-tracks, repeat(7, minmax(0, 1fr)));
		column-gap: var(--wk-gap, 4px);
	}

	.wide .cell {
		container-type: inline-size;
		align-content: start;
		gap: 2px;
		padding: 4px;
		overflow: hidden;
		border-radius: var(--r-sm);
		background: var(--surface);
		box-shadow: inset 0 0 0 1px
			color-mix(in oklch, var(--hairline) calc(var(--edge, 1) * 100%), transparent);
		color: var(--text);
		cursor: pointer;
	}

	.wide .l1 {
		background: light-dark(
			color-mix(in oklch, var(--heat) 6%, var(--surface)),
			color-mix(in oklch, var(--heat) 10%, var(--surface))
		);
	}

	.wide .l2 {
		background: light-dark(
			color-mix(in oklch, var(--heat) 12%, var(--surface)),
			color-mix(in oklch, var(--heat) 18%, var(--surface))
		);
	}

	.wide .l3 {
		background: light-dark(
			color-mix(in oklch, var(--heat) 19%, var(--surface)),
			color-mix(in oklch, var(--heat) 27%, var(--surface))
		);
	}

	.wide .l4 {
		background: light-dark(
			color-mix(in oklch, var(--heat) 27%, var(--surface)),
			color-mix(in oklch, var(--heat) 37%, var(--surface))
		);
	}

	.wide .outside {
		background: transparent;
		box-shadow: none;
	}

	/*
	 * Chrome before 111 and Safari before 16.2 mix no colours: the busyness is the accent laid over
	 * the neutral fill, in a layer under the day's contents; the rings drop their fade.
	 */
	@supports not (color: color-mix(in oklch, red, red)) {
		.l1,
		.l2,
		.l3 {
			isolation: isolate;
			background: var(--track);
		}

		.l1::before,
		.l2::before,
		.l3::before {
			content: '';
			position: absolute;
			inset: 0;
			z-index: -1;
			border-radius: inherit;
			background: var(--heat);
			pointer-events: none;
		}

		.l1::before {
			opacity: 0.25;
		}

		.l2::before {
			opacity: 0.5;
		}

		.l3::before {
			opacity: 0.8;
		}

		.today:not(.selected)::after {
			box-shadow: inset 0 0 0 1.5px var(--accent-text);
		}

		.wide .cell {
			box-shadow: inset 0 0 0 1px var(--hairline);
		}

		.wide .l1,
		.wide .l2,
		.wide .l3,
		.wide .l4 {
			isolation: isolate;
			background: var(--surface);
		}

		.wide .l4::before {
			content: '';
			position: absolute;
			inset: 0;
			z-index: -1;
			border-radius: inherit;
			background: var(--heat);
			pointer-events: none;
		}

		.wide .l1::before {
			opacity: 0.08;
		}

		.wide .l2::before {
			opacity: 0.15;
		}

		.wide .l3::before {
			opacity: 0.23;
		}

		.wide .l4::before {
			opacity: 0.32;
		}

		.wide .outside {
			background: transparent;
			box-shadow: none;
		}

		.wide .outside::before {
			content: none;
		}
	}

	/*
	 * Days of the next and previous month recede: fainter ink and fainter events, still links. The
	 * ink is the muted one, which still reads at 4.5:1; only the colour bars fade.
	 */
	.wide .outside .day,
	.wide .outside .chip,
	.wide .outside .chip .time,
	.wide .outside .more {
		color: var(--text-muted);
	}

	.wide .outside .chip .bar {
		opacity: 0.5;
	}

	.wide .outside .chip.all-day {
		background: color-mix(in oklch, var(--sw-container) 50%, transparent);
	}

	/*
	 * Without color-mix() (Chrome before 111, Safari before 16.2) the mix above would leave no fill
	 * at all: the half-strength fill is the event's colour in a layer under the words instead.
	 */
	@supports not (color: color-mix(in oklch, red, red)) {
		.wide .outside .chip.all-day {
			position: relative;
			isolation: isolate;
			background: transparent;
		}

		.wide .outside .chip.all-day::before {
			content: '';
			position: absolute;
			inset: 0;
			z-index: -1;
			border-radius: inherit;
			background: var(--sw-container);
			opacity: 0.5;
			pointer-events: none;
		}
	}

	.wide .day {
		justify-self: start;
		place-items: center;
		inline-size: 28px;
		block-size: 28px;
		/* The same inset as the events' colour bars (the cell's 4px and the chip's own 4px). */
		margin-block-start: 2px;
		margin-inline-start: 2px;
		border-radius: var(--r-pill);
		font-size: 0.9375rem;
	}

	.wide .day::before {
		content: '';
		position: absolute;
		inset: 0;
	}

	/*
	 * A rounded square whose corners follow the cell's (its 10px radius less the 4px of padding).
	 * The digits are centred on their own height: the trim goes on the number's box, since the
	 * button around it is a grid and has no lines of its own to trim.
	 */
	.wide .today .day {
		border-radius: calc(var(--r-sm) - 4px);
		background: var(--accent);
		color: var(--on-accent);
		font: 500 1.0625rem / 1 var(--font-display);
	}

	.wide .today .number {
		text-box: trim-both cap alphabetic;
	}

	.wide .exam {
		inset-block-start: 8px;
		inset-inline-end: 8px;
	}

	.chips {
		position: relative;
		display: grid;
		gap: 2px;
		min-inline-size: 0;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/*
	 * The events take no part in the height of their row: it is what decides how many are shown, and
	 * where the grid is as low as it can be, each line shown would make the row taller, and one line
	 * fewer lower, while its height is being told (the browser reports that as an error).
	 */
	.chips,
	.chip-skeleton {
		block-size: 0;
	}

	.chips li {
		min-inline-size: 0;
	}

	.chip,
	.more {
		display: flex;
		align-items: center;
		gap: 5px;
		inline-size: 100%;
		min-inline-size: 0;
		block-size: 20px;
		padding-inline: 4px 6px;
		border-radius: var(--r-2xs);
		color: var(--text);
		font: 500 0.75rem / 1 var(--font-ui);
		text-align: start;
		cursor: pointer;
	}

	.chip .bar {
		flex: none;
		inline-size: 3px;
		block-size: 12px;
		border-radius: 2px;
		background: var(--sw-accent);
	}

	/* Darker than the muted ink: it sits on the heat tint, where muted text loses contrast. */
	.chip .time {
		flex: none;
		color: color-mix(in oklch, var(--text-muted) 65%, var(--text));
		font-variant-numeric: tabular-nums;
	}

	.chip .name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.chip .short {
		display: none;
		font-weight: 600;
	}

	/* "09:30 Sistemi Operativi" where a column has room, "09:30 SO" or "SO" where it hasn't. */
	@container (width < 110px) {
		.chip .name {
			display: none;
		}

		.chip .short {
			display: inline;
		}
	}

	@container (width < 84px) {
		.chip .time {
			display: none;
		}
	}

	.chip.cancelled .name {
		text-decoration: line-through;
	}

	/* An all-day event is a filled bar, with no time. */
	.chip.all-day {
		background: var(--sw-container);
		color: var(--sw-ink);
		font-weight: 600;
	}

	/* Darker than the muted ink, as the chips' times: they sit on the heat tint. */
	.more,
	.summary-dots {
		color: color-mix(in oklch, var(--text-muted) 65%, var(--text));
		font-weight: 600;
	}

	/*
	 * Without color-mix() the darker ink is invalid once its variables are in, and the text would
	 * take its parent's colour, the white of a busy day included: the full ink instead, which keeps
	 * its contrast on the tint.
	 */
	@supports not (color: color-mix(in oklch, red, red)) {
		.chip .time,
		.more,
		.summary-dots {
			color: var(--text);
		}
	}

	.summary-dots {
		display: flex;
		align-items: center;
		gap: 6px;
		inline-size: 100%;
		min-inline-size: 0;
		block-size: 20px;
		padding-inline: 4px 6px;
		border-radius: var(--r-2xs);
		font: 600 0.75rem / 1 var(--font-ui);
		font-variant-numeric: tabular-nums;
		cursor: pointer;
	}

	.dots {
		display: inline-flex;
		align-items: center;
		gap: 3px;
	}

	.dot {
		inline-size: 6px;
		block-size: 6px;
		border-radius: 50%;
		background: var(--sw-accent);
	}

	@media (hover: hover) {
		.chip:hover,
		.more:hover,
		.summary-dots:hover {
			background: var(--state-hover);
		}
	}

	.chip-skeleton {
		padding: 4px;
	}

	/* A month's rows share the page's height: their words grow as far as the rows hold them. */
	:global(html[data-large-text]) .wide .day {
		font-size: min(0.9375rem, 20px);
	}

	:global(html[data-large-text]) .wide .today .day {
		font-size: min(1.0625rem, 20px);
	}

	:global(html[data-large-text]) .chip,
	:global(html[data-large-text]) .more,
	:global(html[data-large-text]) .summary-dots {
		font-size: min(0.75rem, 16px);
	}

	:global(html[data-large-text]) .wide .weekdays span {
		font-size: min(0.6875rem, 18px);
	}
</style>
