<script lang="ts">
	import { untrack } from 'svelte';
	import IconCalendarDots from '~icons/ph/calendar-dots';
	import IconPlus from '~icons/ph/plus';
	import IconStack from '~icons/ph/stack';
	import { monthOf } from '#lib/format/days.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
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
	/* The floating buttons fade and shrink as the month's agenda opens over them, as on Android. */
	const fabFade = $derived(view === 'month' ? agendaProgress : 0);
	let sheetRoom = $state(220);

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
			sheetRoom = Math.max(160, window.innerHeight - legend.getBoundingClientRect().bottom - 16);
		};
		const observer = new ResizeObserver(update);
		observer.observe(legend);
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
	<div class="views">
		<SegmentedControl
			options={segments}
			value={view}
			label={m.calendar_view_label()}
			size="lg"
			full
			onchange={(value) => ctl.setView(value)}
		/>
	</div>
	<!-- Beside the views, so the header keeps taking no room on phones. -->
	<span class={['calendars', { flagged: ctl.anyHidden }]}>
		<IconButton
			icon={IconStack}
			label={ctl.anyHidden
				? `${m.calendars_title()} · ${m.calendars_some_hidden()}`
				: m.calendars_title()}
			variant="outline"
			size="lg"
			onclick={ctl.calendars.showList}
		/>
	</span>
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
					<div class="month">
						<MonthGrid
							month={monthOf(date)}
							byDay={data.byDay}
							selected={date}
							today={ctl.today}
							variant="compact"
							loading={ctl.loading}
							colors={data.catalog.colors}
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
								colors={data.catalog.colors}
								onopen={ctl.open}
							/>
						{/snippet}
					</AgendaSheet>
				{/if}
			</div>
		{/key}
	</PullToRefresh>
{/if}
<!-- Floating over the timeline's foot, above the tab bar: back to today, and a new event. -->
<div class="dock">
	{#if !ctl.todayOnScreen && !data.failed}
		<div class="fab" style:opacity={1 - fabFade} style:--fab-scale={1 - fabFade * 0.2}>
			<Button variant="tonal" size="lg" icon={IconCalendarDots} onclick={() => ctl.goTo(ctl.today)}>
				{m.calendar_go_to_today()}
			</Button>
		</div>
	{/if}
	<div class="fab add" style:opacity={1 - fabFade} style:--fab-scale={1 - fabFade * 0.2}>
		<IconButton
			icon={IconPlus}
			label={m.calendars_event_new()}
			variant="solid"
			size="lg"
			onclick={ctl.newEvent}
		/>
	</div>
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
		display: flex;
		align-items: center;
		gap: var(--sp-2);
		padding: var(--page-padding-top) var(--gutter) var(--sp-3);
		background: var(--calendar-bg, var(--bg));
	}

	.views {
		flex: 1;
		min-inline-size: 0;
	}

	.calendars {
		position: relative;
		display: inline-flex;
	}

	/* A dot over the button while a calendar is hidden, as Android's top bar lights up. */
	.flagged::after {
		content: '';
		position: absolute;
		inset-block-start: 4px;
		inset-inline-end: 4px;
		inline-size: 10px;
		block-size: 10px;
		border-radius: var(--r-pill);
		background: var(--accent);
		box-shadow: 0 0 0 2px var(--calendar-bg, var(--bg));
		pointer-events: none;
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
		align-items: flex-end;
		justify-content: flex-end;
		gap: 12px;
		pointer-events: none;
	}

	.dock > * {
		pointer-events: auto;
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

	/* Square like the Today button beside it, as Android's floating buttons are. */
	.add :global(.btn) {
		border-radius: var(--r-sm);
	}
</style>
