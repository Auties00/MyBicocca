<script lang="ts">
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconCaretLeft from '~icons/ph/caret-left';
	import IconCaretRight from '~icons/ph/caret-right';
	import IconMagnifyingGlassMinus from '~icons/ph/magnifying-glass-minus';
	import IconMagnifyingGlassPlus from '~icons/ph/magnifying-glass-plus';
	import IconCalendarDots from '~icons/ph/calendar-dots';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { expanded } from '#lib/ui/media.ts';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import { textScale } from '#lib/ui/textScale.ts';
	import type { CalendarView } from '../nav.svelte.ts';
	import { oneRowMin } from '../toolbarRow.ts';

	interface Props {
		view: CalendarView;
		/** The period on screen, under the page title: "Ottobre 2026". */
		title: string;
		/** Whether today is on screen: the Today button rests then. */
		showsToday: boolean;
		refreshing: boolean;
		/** A panel is docked beside the calendar: the views then span the panel's width. */
		docked: boolean;
		zoom: number;
		zoomMin: number;
		zoomMax: number;
		onview: (view: CalendarView) => void;
		onstep: (delta: -1 | 1) => void;
		ontoday: () => void;
		onzoom: (factor: number) => void;
		onrefresh: () => void;
		/** Opens the Calendari sheet. */
		oncalendars: () => void;
		/** Some calendar is hidden: the Edit events button carries a dot. */
		hidden?: boolean;
	}

	let {
		view,
		title,
		showsToday,
		refreshing,
		docked,
		zoom,
		zoomMin,
		zoomMax,
		onview,
		onstep,
		ontoday,
		onzoom,
		onrefresh,
		oncalendars,
		hidden = false
	}: Props = $props();

	const views = $derived([
		{ value: 'day' as const, label: m.calendar_view_day() },
		{ value: 'week' as const, label: m.calendar_view_week() },
		{ value: 'month' as const, label: m.calendar_view_month() }
	]);

	const previous = $derived(
		view === 'day'
			? m.calendar_previous_day()
			: view === 'week'
				? m.calendar_previous_week()
				: m.calendar_previous_month()
	);
	const next = $derived(
		view === 'day'
			? m.calendar_next_day()
			: view === 'week'
				? m.calendar_next_week()
				: m.calendar_next_month()
	);

	let headerWidth = $state(0);
	/* Wider locales ("Settimana" / "Modifica eventi") need extra room to stay on a single row. */
	const longLabels = $derived(m.calendar_view_week().length + m.calendars_edit().length > 18);
	/*
	 * Where all controls won't fit cleanly on one row beside the title, only the page's actions stay
	 * beside it: the days and the views have the header's meta row, at its two ends. That keeps the
	 * title and subtitle tightly paired and avoids jagged 2-row wrapping.
	 */
	const oneRow = $derived.by(() => {
		const scale = textScale();
		/* Below 1024 px there are fewer controls: 820 px do, at the usual text size. */
		if (!expanded.current && scale <= 1) return 820;
		return oneRowMin({ docked, longLabels, scale });
	});
	const split = $derived(headerWidth > 0 && headerWidth < oneRow);
</script>

{#snippet refresh()}
	<!-- Below 1024 px a pull refreshes instead. -->
	{#if expanded.current}
		<IconButton
			icon={IconArrowClockwise}
			label={refreshing ? m.calendar_refreshing() : m.calendar_refresh()}
			loading={refreshing}
			onclick={onrefresh}
		/>
	{/if}
{/snippet}

{#snippet navigation()}
	<div class="nav">
		<Button variant={showsToday ? 'ghost' : 'tonal'} onclick={ontoday} aria-keyshortcuts="T">
			{m.calendar_today()}
		</Button>
		<div class="steps">
			<IconButton
				icon={IconCaretLeft}
				label={previous}
				shortcut={['left']}
				onclick={() => onstep(-1)}
			/>
			<IconButton
				icon={IconCaretRight}
				label={next}
				shortcut={['right']}
				onclick={() => onstep(1)}
			/>
		</div>
	</div>
{/snippet}

<!--
	Where the side column has no room, the density is here; otherwise it is at its foot. The month has
	none: it stands where nothing moves when it goes, before a row that ends at the page's edge and
	after one that starts there.
-->
{#snippet density()}
	<div class={['zoom', { idle: view === 'month' }]} role="group" aria-label={m.calendar_density()}>
		<IconButton
			icon={IconMagnifyingGlassMinus}
			label={m.calendar_zoom_out()}
			shortcut={['-']}
			disabled={zoom <= zoomMin}
			onclick={() => onzoom(1 / 1.2)}
		/>
		<IconButton
			icon={IconMagnifyingGlassPlus}
			label={m.calendar_zoom_in()}
			shortcut={['+']}
			disabled={zoom >= zoomMax}
			onclick={() => onzoom(1.2)}
		/>
	</div>
{/snippet}

{#snippet editButton()}
	<!-- Below 1024 px the floating button opens the calendars instead. -->
	{#if expanded.current}
		<span class={['calendars', { flagged: hidden }]}>
			<Button variant="solid" icon={IconCalendarDots} onclick={oncalendars} aria-keyshortcuts="C">
				{m.calendars_edit()}{#if hidden}<span class="sr-only">, {m.calendars_some_hidden()}</span
					>{/if}
			</Button>
		</span>
	{/if}
{/snippet}

{#snippet viewSwitcher()}
	<div class="views">
		<SegmentedControl
			options={views}
			value={view}
			label={m.calendar_view_label()}
			full
			onchange={(value) => onview(value)}
		/>
	</div>
{/snippet}

{#snippet splitControls()}
	<div class={['controls', 'bar-row', { docked }]}>
		{@render navigation()}
		{@render density()}
		{@render viewSwitcher()}
	</div>
{/snippet}

<div class="toolbar" bind:clientWidth={headerWidth}>
	<PageHeader title={m.calendar_title()} meta={split ? splitControls : undefined}>
		{#snippet subtitle()}
			<!-- Plain text: the side column and, in month, the grid are the date pickers. -->
			<span aria-live="polite">{title}</span>
		{/snippet}
		{#snippet actions()}
			{#if split}
				<div class="page-actions">
					{@render refresh()}
					{@render editButton()}
				</div>
			{:else}
				<div class={['controls', { docked }]}>
					{@render density()}
					{@render refresh()}
					{@render navigation()}
					{@render editButton()}
					{@render viewSwitcher()}
				</div>
			{/if}
		{/snippet}
	</PageHeader>
</div>

<style>
	.toolbar {
		min-inline-size: 0;
	}

	.page-actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
	}

	.controls.bar-row {
		flex: 1;
		min-inline-size: 0;
	}

	.controls.bar-row .views {
		margin-inline-start: auto;
	}

	@media (width >= 1024px) {
		.controls:not(.bar-row) {
			flex-wrap: nowrap;
			justify-content: flex-end;
		}
	}

	.nav {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.calendars {
		position: relative;
		display: inline-flex;
	}

	/* Subtle status dot on the corner while a calendar is hidden. */
	.flagged::after {
		content: '';
		position: absolute;
		inset-block-start: -3px;
		inset-inline-end: -3px;
		inline-size: 10px;
		block-size: 10px;
		border-radius: var(--r-pill);
		background: var(--accent);
		box-shadow: 0 0 0 2px var(--bg);
		pointer-events: none;
	}

	/* --views-w is set by WideCalendar beside a docked panel. */
	.controls.docked .views {
		inline-size: var(--views-w, auto);
	}

	.steps,
	.zoom {
		display: flex;
		gap: 2px;
	}

	/* The density sits at the foot of the side column; this copy is for when that column is hidden. */
	.zoom {
		display: none;
	}

	@container calendar (width < 1100px) {
		.controls:not(.docked) .zoom {
			display: flex;
		}
	}

	@container calendar (width < 1460px) {
		.controls.docked .zoom {
			display: flex;
		}
	}

	/* Chrome before 105 and Safari before 16 query no container: the side column never shows there. */
	@supports not (container-type: inline-size) {
		.zoom {
			display: flex;
		}
	}

	.zoom.zoom.zoom.idle {
		display: none;
	}
</style>
