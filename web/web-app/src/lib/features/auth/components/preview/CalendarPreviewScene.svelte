<script lang="ts">
	import '#lib/features/calendar/swatch.css';
	import '#lib/features/calendar/weekColumns.css';
	import { monthName, monthYear, weekSpan, weekdayDay } from '#lib/features/calendar/format.ts';
	import { ZOOM_MAX, ZOOM_MIN } from '#lib/features/calendar/layout.ts';
	import CalendarToolbar from '#lib/features/calendar/components/CalendarToolbar.svelte';
	import Timeline from '#lib/features/calendar/components/Timeline.svelte';
	import WeekHeads from '#lib/features/calendar/components/WeekHeads.svelte';
	import WeekStrip from '#lib/features/calendar/components/WeekStrip.svelte';
	import type { IsoDate } from '#lib/format/days.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Page from '#lib/ui/Page.svelte';
	import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import PreviewAppShell, { type PreviewShellClass } from './PreviewAppShell.svelte';
	import {
		PREVIEW_CALENDAR_BY_DAY,
		PREVIEW_NOW,
		PREVIEW_TODAY,
		PREVIEW_WEEK_DAYS
	} from './previewData.ts';

	interface Props {
		sizeClass: PreviewShellClass;
		loading?: boolean;
		selectedDate?: IsoDate;
		/** When false, the Today button uses tonal accent styling (great for showing palette tinting). */
		showsToday?: boolean;
	}

	let {
		sizeClass,
		loading = false,
		selectedDate = PREVIEW_TODAY,
		showsToday = true
	}: Props = $props();

	let zoom = $derived(sizeClass === 'compact' ? 0.74 : sizeClass === 'medium' ? 0.88 : 0.98);

	const span = { start: 8 * 60, end: 18 * 60 };
	const compact = $derived(sizeClass === 'compact');

	const segments = $derived([
		{ value: 'day' as const, caption: m.calendar_view_day(), label: weekdayDay(selectedDate) },
		{ value: 'week' as const, caption: m.calendar_view_week(), label: weekSpan(selectedDate) },
		{ value: 'month' as const, caption: m.calendar_view_month(), label: monthName(selectedDate) }
	]);
</script>

{#snippet wideHeads()}
	<WeekHeads
		mode="week"
		days={PREVIEW_WEEK_DAYS}
		date={selectedDate}
		today={PREVIEW_TODAY}
		byDay={PREVIEW_CALENDAR_BY_DAY}
		onpick={() => {}}
	/>
{/snippet}

<PreviewAppShell {sizeClass} active="calendar" fill>
	<Page width="full" bleed fill>
		<div class={['calendar', { compact }]}>
			{#if compact}
				<div class="segments">
					<SegmentedControl
						options={segments}
						value="day"
						label={m.calendar_view_label()}
						size="lg"
						full
						onchange={() => {}}
					/>
				</div>
				<div class="mode">
					<div class="day-strip">
						<WeekStrip
							date={selectedDate}
							today={PREVIEW_TODAY}
							byDay={PREVIEW_CALENDAR_BY_DAY}
							drag={0}
							onpick={() => {}}
						/>
					</div>
					<Timeline
						days={[selectedDate]}
						byDay={PREVIEW_CALENDAR_BY_DAY}
						window={span}
						now={PREVIEW_NOW}
						bind:zoom
						narrow
						{loading}
						selectedId={null}
						bottomInset="82px"
						label={m.calendar_title()}
						onopen={() => {}}
					/>
				</div>
			{:else}
				<div class="bar">
					<CalendarToolbar
						view="week"
						title={monthYear(selectedDate)}
						{showsToday}
						refreshing={false}
						docked={false}
						{zoom}
						zoomMin={ZOOM_MIN}
						zoomMax={ZOOM_MAX}
						onview={() => {}}
						onstep={() => {}}
						ontoday={() => {}}
						onzoom={() => {}}
						oncalendars={() => {}}
						onnew={() => {}}
						onrefresh={() => {}}
					/>
				</div>
				<section
					class="main wk-scope"
					style:--wk-sat={0.5}
					style:--wk-sun={0.5}
					style:--wk-figure={1}
					style:--wk-gap="0px"
				>
					<Timeline
						days={PREVIEW_WEEK_DAYS}
						byDay={PREVIEW_CALENDAR_BY_DAY}
						window={span}
						now={PREVIEW_NOW}
						bind:zoom
						narrow={false}
						header={wideHeads}
						{loading}
						selectedId={null}
						bottomInset="12px"
						label={m.calendar_title()}
						onopen={() => {}}
					/>
				</section>
			{/if}
		</div>
	</Page>
</PreviewAppShell>

<style>
	.calendar {
		--calendar-bg: var(--bg);
		display: flex;
		flex: 1;
		flex-direction: column;
		min-block-size: 0;
		block-size: 100%;
		container: calendar / inline-size;
	}

	.compact {
		--calendar-inline-start: var(--sp-4);
		--calendar-inline-end: var(--sp-4);
	}

	.segments {
		flex: none;
		padding: var(--sp-2) var(--gutter) var(--sp-3);
		background: var(--calendar-bg, var(--bg));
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

	.bar {
		flex: none;
		padding: var(--page-padding-top) var(--gutter) var(--sp-5);
	}

	.main {
		--timeline-label-w: calc(var(--gutter) + 36px);
		position: relative;
		flex: 1;
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
		min-block-size: 0;
	}
</style>
