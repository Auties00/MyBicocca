<script lang="ts">
	import '../swatch.css';
	import '../weekColumns.css';
	import { onMount } from 'svelte';
	import { session } from '#lib/data/session.svelte.ts';
	import { CalendarImport } from '#lib/features/calendars/importing.svelte.ts';
	import { takePendingCalendar } from '#lib/features/calendars/pending.ts';
	import ManageCourses from '#lib/features/courseSelection/components/ManageCourses.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { registerShortcuts } from '#lib/ui/shortcuts.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { CalendarController } from '../controller.svelte.ts';
	import { provideEventVisibility } from '../visibility.ts';
	import CalendarsSheet from './CalendarsSheet.svelte';
	import CompactCalendar from './CompactCalendar.svelte';
	import EventOverlay from './EventOverlay.svelte';
	import ImportPane from './ImportPane.svelte';
	import OverflowList from './OverflowList.svelte';
	import WideCalendar from './WideCalendar.svelte';

	const ctl = new CalendarController();
	provideEventVisibility({
		hidden: (event) => !ctl.data.shows(event),
		show: (event) => {
			const owner = ctl.data.owners.get(event.id);
			if (owner) ctl.calendars.setVisible([owner], true);
		}
	});

	/* A calendar link opened from outside, or before signing in: its preview opens beside the week. */
	let importing = $state.raw<CalendarImport | null>(null);
	onMount(() => {
		const fragment = takePendingCalendar();
		const scope = session.current;
		if (fragment && scope) {
			importing = new CalendarImport(fragment, scope, ctl.calendars.usedColors, ctl.today);
		}
	});

	registerShortcuts(() => [
		{ keys: [['t']], label: m.calendar_go_to_today() },
		{ keys: [['d'], ['w'], ['m']], label: m.calendar_keys_views() },
		{ keys: [['c']], label: m.calendars_keys_open() },
		{ keys: [['left'], ['right']], label: m.calendar_keys_step() },
		...(ctl.view === 'month'
			? [{ keys: [['up'], ['down']], label: m.calendar_keys_step_month() }]
			: []),
		...(ctl.view === 'month' ? [] : [{ keys: [['+'], ['-']], label: m.calendar_keys_zoom() }]),
		...(ctl.nav.eventId && ctl.docked
			? [{ keys: [['esc']], label: m.calendar_detail_close() }]
			: [])
	]);
</script>

<svelte:window onkeydown={ctl.keydown} onpagehide={ctl.remember} />

<div
	class={['calendar', { compact: ctl.compact, month: ctl.view === 'month' }]}
	bind:this={ctl.root}
	bind:clientWidth={ctl.width}
>
	<!-- Nothing for the few frames storage takes: the grid paints once, in its final shape. -->
	{#if ctl.data.primed}
		{#if ctl.compact}
			<CompactCalendar {ctl} />
		{:else}
			<WideCalendar {ctl} />
		{/if}
	{/if}
</div>

{#if ctl.overlaid}
	<EventOverlay {ctl} />
{/if}

<OverflowList {ctl} />

<CalendarsSheet
	manager={ctl.calendars}
	onmanagecourses={ctl.manageCourses}
	onimport={(fragment) => {
		if (session.current) {
			importing = new CalendarImport(
				fragment,
				session.current,
				ctl.calendars.usedColors,
				ctl.today
			);
		}
	}}
/>
<ImportPane
	{importing}
	shown={ctl.data.events}
	onadd={async (calendar) => {
		const store = ctl.calendars.store;
		if (store && (await calendar.add(store))) {
			toast.success(m.calendars_import_added({ name: calendar.name }));
			importing = null;
		} else {
			toast.error(m.calendars_failed(), { afterLock: 'same-account' });
		}
	}}
	onclose={() => (importing = null)}
/>
<ManageCourses bind:open={ctl.managing} careerId={ctl.managedCareer} />

<style>
	/* The page fills the window under the top bar; on phones it runs under the floating tab bar. */
	.calendar {
		--calendar-bg: var(--bg);
		display: flex;
		flex: 1;
		flex-direction: column;
		min-block-size: 480px;
		container: calendar / inline-size;
		overscroll-behavior-y: contain;
	}

	/*
	 * Its own height, not the page's: on a phone on its side the window is lower than its least, and the
	 * page around it and the shell grow with it.
	 */
	@media screen {
		.calendar {
			flex: none;
			block-size: calc(100dvh - var(--fill-top, 0px));
		}
	}

	/*
	 * Its least height fits, under the top bar, in the window of a small phone with the browser's
	 * toolbar out (433 px high in Firefox on a screen of 640, 400 with the system's three buttons), and
	 * only the hours scroll. Where the page
	 * is higher than its window by less than that toolbar, Firefox on Android folds the toolbar instead
	 * of scrolling the page, and takes a scroll by script back.
	 */
	.compact {
		--calendar-least: 340px;
		--calendar-inline-start: var(--sp-4);
		--calendar-inline-end: var(--sp-4);
		min-block-size: var(--calendar-least);
	}

	/*
	 * The month is as long as what it holds: the page scrolls it out from under the agenda. In Safari 17,
	 * Chrome before 129 and Firefox 115 a size container's overflow, here and in the page, cannot be
	 * scrolled to.
	 */
	@media screen {
		:global(html:not([data-bars-unpinned])) .compact.month {
			block-size: auto;
			min-block-size: max(var(--calendar-least), calc(100dvh - var(--fill-top, 0px)));
		}
	}

	/* The bar over the views is taller: they keep their height, and the page scrolls. */
	:global(html[data-large-text]) .calendar {
		min-block-size: calc(480px + (var(--text-scale, 1) - 1) * 160px);
	}

	/* In a window too low for the shell's bars (AppShell) it is a page as long as what it holds. */
	:global(html[data-bars-unpinned]) .compact {
		block-size: auto;
		min-block-size: 0;
	}
</style>
