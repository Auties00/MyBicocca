<script lang="ts">
	import { untrack } from 'svelte';
	import IconCalendarDots from '~icons/ph/calendar-dots';
	import { monthOf } from '#lib/format/days.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import type { CalendarController } from '../controller.svelte.ts';
	import { monthName, weekSpan, weekdayDay } from '../format.ts';
	import AgendaList from './AgendaList.svelte';
	import AgendaSheet from './AgendaSheet.svelte';
	import BusyLegend from './BusyLegend.svelte';
	import CalendarTimeline from './CalendarTimeline.svelte';
	import MiniMonth from './MiniMonth.svelte';
	import MonthGrid from './MonthGrid.svelte';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';
	import SyncStatus from './SyncStatus.svelte';
	import TurnoPrompt from './TurnoPrompt.svelte';
	import WeekStrip from './WeekStrip.svelte';

	interface Props {
		ctl: CalendarController;
	}

	let { ctl }: Props = $props();

	const view = $derived(ctl.view);
	const date = $derived(ctl.date);
	const data = $derived(ctl.data);
	const initialView = untrack(() => view);
	let switchedView = $state(false);
	$effect.pre(() => {
		if (view !== initialView) switchedView = true;
	});

	let drag = $state(0);
	let agendaProgress = $state(0);
	let sheetRoom = $state(220);
	/* Room below the month for the collapsed sheet in a low window, so the page scrolls past it. */
	let sheetOverlap = $state(0);

	const segments = $derived([
		{ value: 'day' as const, caption: m.calendar_view_day(), label: weekdayDay(date) },
		{ value: 'week' as const, caption: m.calendar_view_week(), label: weekSpan(date) },
		{ value: 'month' as const, caption: m.calendar_view_month(), label: monthName(date) }
	]);

	/* Re-tapping the active segment opens the date picker, as on Android. */
	let tappedActive = false;
	function segmentDown(event: PointerEvent) {
		const input = (event.target as Element).closest('label')?.querySelector('input');
		tappedActive = input?.value === view;
	}
	function segmentClick() {
		if (tappedActive) ctl.picking = true;
		tappedActive = false;
	}
	function segmentKey(event: KeyboardEvent) {
		if (event.key === 'Enter' && (event.target as HTMLInputElement).value === view) {
			ctl.picking = true;
		}
	}

	/* The agenda sheet takes the room the month grid leaves, measured from the legend down. */
	function measureRoom(legend: HTMLElement) {
		const update = () => {
			// From the top of the page, as it opens.
			const room = window.innerHeight - legend.getBoundingClientRect().bottom - window.scrollY - 16;
			sheetRoom = Math.max(160, room);
			// The page ends with the legend. To scroll the legend clear of a sheet that covers it, the page
			// must go on below it for the sheet's height and the gap: it then scrolls by just what is
			// covered.
			sheetOverlap = room < 160 ? 160 + 16 : 0;
		};
		const observer = new ResizeObserver(update);
		observer.observe(legend);
		// The legend moves without resizing when the month above it grows (fonts, the month's events).
		if (legend.parentElement) observer.observe(legend.parentElement);
		observer.observe(document.documentElement);
		update();
		return () => observer.disconnect();
	}

	function pick(day: string) {
		ctl.picking = false;
		ctl.goTo(day);
	}
</script>

<PageHeader title={m.calendar_title()}>
	{#snippet subtitle()}<span aria-live="polite">{ctl.title}</span>{/snippet}
</PageHeader>
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={['segments', { week: view === 'week' }]}
	data-sticky-join={view === 'week' ? 'below' : undefined}
	onpointerdown={segmentDown}
	onclick={segmentClick}
	onkeydown={segmentKey}
>
	<SegmentedControl
		options={segments}
		value={view}
		label={m.calendar_view_label()}
		size="lg"
		full
		onchange={(value) => ctl.setView(value)}
	/>
</div>
<SyncStatus {data} />
{#if !data.failed}
	<PullToRefresh
		onrefresh={data.refresh}
		refreshing={data.refreshing && data.hydrated}
		label={m.calendar_refreshing()}
	>
		{#key view}
			<div class={['mode', { 'view-enter': switchedView }]}>
				{#if view === 'day'}
					<div class="day-strip">
						<WeekStrip
							{date}
							today={ctl.today}
							byDay={data.byDay}
							{drag}
							onpick={(day) => ctl.goTo(day)}
						/>
					</div>
					<CalendarTimeline {ctl} ondrag={(fraction) => (drag = fraction)} />
				{:else if view === 'week'}
					<CalendarTimeline {ctl} />
				{:else}
					<div class="month" style:padding-block-end="{sheetOverlap}px">
						<MonthGrid
							month={monthOf(date)}
							byDay={data.byDay}
							selected={date}
							today={ctl.today}
							variant="compact"
							loading={ctl.loading}
							onselect={(day) => ctl.goTo(day)}
						/>
						<div {@attach measureRoom}><BusyLegend /></div>
					</div>
					<AgendaSheet collapsed={sheetRoom} bind:progress={agendaProgress}>
						{#snippet children(expanded)}
							<AgendaList
								{date}
								today={ctl.today}
								minute={ctl.now.minutes}
								events={ctl.dayEvents}
								loading={ctl.loading}
								expandable={expanded}
								courses={data.courses}
								onopen={ctl.open}
							/>
						{/snippet}
					</AgendaSheet>
				{/if}
			</div>
		{/key}
	</PullToRefresh>
{/if}
<!-- Floating over the timeline's foot, above the tab bar. -->
<div class="dock">
	{#if !ctl.todayOnScreen && !data.failed}
		<div
			class="fab"
			style:opacity={view === 'month' ? 1 - agendaProgress : 1}
			style:--fab-scale={view === 'month' ? 1 - agendaProgress * 0.2 : 1}
		>
			<Button variant="solid" size="lg" icon={IconCalendarDots} onclick={() => ctl.goTo(ctl.today)}>
				{m.calendar_go_to_today()}
			</Button>
		</div>
	{/if}
	{#if ctl.prompt && !data.failed}
		{@const course = ctl.prompt}
		<div class="prompt">
			<TurnoPrompt
				{course}
				compact
				onchoose={(choice) => ctl.chooseTurno(course.activityCode, choice)}
			/>
		</div>
	{/if}
</div>

<Overlay
	bind:open={ctl.picking}
	title={m.calendar_pick_day()}
	size="sm"
	instantEntrance={view === 'week'}
>
	{#if ctl.picking}
		<MiniMonth
			selected={date}
			today={ctl.today}
			range={ctl.period}
			byDay={data.byDay}
			autofocus
			onpick={pick}
		/>
	{/if}
	{#snippet footer()}
		<Button variant="tonal" onclick={() => pick(ctl.today)}>{m.calendar_today()}</Button>
	{/snippet}
</Overlay>

<style>
	.segments {
		position: relative;
		z-index: 1;
		flex: none;
		padding: var(--page-padding-top) var(--gutter) var(--sp-3);
		background: var(--calendar-bg, var(--bg));
	}

	.week {
		--sticky-join-bg: var(--calendar-bg, var(--bg));
		padding-block-end: 0;
	}

	.dock {
		position: fixed;
		inset-inline: 16px;
		inset-block-end: calc(var(--shell-inset-bottom) + 12px);
		z-index: var(--z-nav);
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 12px;
		pointer-events: none;
	}

	.dock > * {
		pointer-events: auto;
	}

	.prompt {
		align-self: stretch;
		border-radius: var(--r-md);
		box-shadow: var(--elev-3);
	}

	.mode {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-block-size: 0;
	}

	.day-strip {
		flex: none;
		padding: 0 var(--sp-2) var(--sp-2) calc(38px + var(--sp-1));
	}

	.month {
		display: grid;
		gap: var(--sp-5);
		padding: var(--sp-1) var(--gutter) 0;
	}

	.fab {
		transform: scale(var(--fab-scale, 1));
		transform-origin: bottom right;
	}

	.fab :global(.btn) {
		box-shadow: var(--elev-3);
	}
</style>
