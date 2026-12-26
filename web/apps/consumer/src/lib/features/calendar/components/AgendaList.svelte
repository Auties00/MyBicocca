<script lang="ts">
	import type { MoodleEnrolledCourse } from '@mybicocca/data-api/elearning';
	import type { IsoDate } from '#lib/format/days.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { dayMonth } from '../format.ts';
	import type { CalendarEvent } from '../model.ts';
	import type { CalendarColors } from '../palette.ts';
	import AgendaRow from './AgendaRow.svelte';
	import EventDetail from './EventDetail.svelte';

	interface Props {
		date: IsoDate;
		today: IsoDate;
		/** The minute of the day now, for what is in progress. */
		minute: number;
		events: readonly CalendarEvent[];
		loading?: boolean;
		/** Rows unfold their details in place instead of opening them (the expanded agenda sheet). */
		expandable?: boolean;
		courses?: readonly MoodleEnrolledCourse[];
		/** The event whose details are open beside the list. */
		selectedId?: string | null;
		/** The serif date of the phone sheet, or a quieter one beside the toolbar's serif title. */
		heading?: 'large' | 'medium';
		/** What comes next beyond the day, such as the next exam and deadline. */
		upcoming?: readonly CalendarEvent[];
		/** The colours the user gave their calendars. */
		colors?: CalendarColors;
		onopen: (event: CalendarEvent, row: HTMLElement) => void;
	}

	let {
		date,
		today,
		minute,
		events,
		loading = false,
		expandable = false,
		courses,
		selectedId = null,
		heading = 'large',
		upcoming = [],
		colors,
		onopen
	}: Props = $props();

	const headingId = $props.id();
	const upcomingId = `${headingId}-upcoming`;

	/* One row open at a time; collapsing the sheet or changing day folds it. */
	let expandedId = $derived.by<string | null>(() => {
		void date;
		void expandable;
		return null;
	});
	let detailPage = $state<'event' | 'courses'>('event');

	function activate(event: CalendarEvent, row: HTMLElement) {
		if (!expandable) {
			onopen(event, row);
			return;
		}
		detailPage = 'event';
		expandedId = expandedId === event.id ? null : event.id;
	}
</script>

{#snippet row(event: CalendarEvent, withDate: boolean)}
	<AgendaRow
		{event}
		{today}
		{minute}
		{withDate}
		{colors}
		selected={event.id === selectedId}
		expandable={expandable && !withDate}
		open={expandable && !withDate && expandedId === event.id}
		anchor={!withDate}
		onactivate={activate}
	>
		<EventDetail {event} {courses} bind:page={detailPage} dense inset />
	</AgendaRow>
{/snippet}

<div class="agenda">
	<section class="day" aria-labelledby={headingId}>
		<header class="head" data-sheet-heading>
			<p class="overline">
				{date === today ? m.calendar_agenda_today() : m.calendar_agenda_selected()}
			</p>
			<h2 id={headingId} class={['date', heading]}>{dayMonth(date)}</h2>
			<p class="count" data-sheet-line>
				{#if loading}
					<Skeleton variant="text" width="5em" />
				{:else}
					{m.calendar_event_count({ count: events.length })}
				{/if}
			</p>
		</header>
		{#if loading}
			<div class="rows" aria-hidden="true">
				{#each [0, 1, 2] as index (index)}
					<div class="skeleton"><Skeleton variant="text" lines={2} /></div>
				{/each}
			</div>
		{:else if events.length === 0}
			<p class="none" data-sheet-line>{m.calendar_no_events()}</p>
		{:else}
			<ul class="rows">
				{#each events as event (event.id)}
					{@render row(event, false)}
				{/each}
			</ul>
		{/if}
	</section>
	{#if upcoming.length > 0 && !loading}
		<section class="upcoming" aria-labelledby={upcomingId}>
			<h3 id={upcomingId} class="overline">{m.calendar_upcoming()}</h3>
			<ul class="rows">
				{#each upcoming as event (event.id)}
					{@render row(event, true)}
				{/each}
			</ul>
		</section>
	{/if}
</div>

<style>
	.agenda {
		display: grid;
		align-content: start;
		gap: var(--sp-6);
	}

	.day,
	.upcoming {
		display: grid;
		align-content: start;
		gap: var(--sp-4);
	}

	.upcoming .overline {
		color: var(--text-muted);
	}

	/* As wide as its text: a floating button keeps clear of it (AgendaSheet). */
	.head {
		display: grid;
		inline-size: fit-content;
		gap: 2px;
	}

	.overline {
		color: var(--accent-text);
		font: var(--type-overline);
		font-size: 0.6875rem;
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.date.large {
		font: var(--type-title-l);
		letter-spacing: var(--track-title-l);
	}

	.date.medium {
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
	}

	.count {
		color: var(--text-muted);
		font: var(--type-label);
		font-weight: 600;
	}

	.none {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.rows {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* Placeholders the shape of `AgendaRow`'s rows. */
	.skeleton {
		border-radius: var(--r-2xs);
		background: light-dark(var(--g3), var(--g4));
		padding: 14px 16px 14px 18px;
	}

	.skeleton:first-child {
		border-start-start-radius: var(--tile-radius, var(--r-lg));
		border-start-end-radius: var(--tile-radius, var(--r-lg));
	}

	.skeleton:last-child {
		border-end-start-radius: var(--tile-radius, var(--r-lg));
		border-end-end-radius: var(--tile-radius, var(--r-lg));
	}
</style>
