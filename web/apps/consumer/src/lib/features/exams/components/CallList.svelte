<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
	import { formatTime } from '#lib/format/dates.ts';
	import { m } from '#lib/paraglide/messages.js';
	import DateBadge from '#lib/ui/DateBadge.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Pieces from '#lib/ui/Pieces.svelte';
	import { callKindLabel, callState } from '../format.ts';
	import { bookingHref } from '../links.ts';
	import {
		callLabel,
		courseRows,
		sameDayCalls,
		windowStatus,
		type Booking,
		type CourseCalls,
		type CourseRow,
		type ExamCall
	} from '../model.ts';

	interface Props {
		groups: readonly CourseCalls[];
		/** Upcoming bookings, shown among their course's calls. */
		booked: readonly Booking[];
		/** The open call's or booking's slug. */
		selected?: string;
		href: (call: ExamCall) => ResolvedPathname;
		now: Date;
		/** The open call stands beside the list. */
		beside?: boolean;
	}

	let { groups, booked, selected, href, now, beside = false }: Props = $props();

	/* After "Booked", which leads the line: a chip at the row's end would squeeze it in a narrow list. */
	function bookedFacts(booking: Booking): string[] {
		const time = booking.at && booking.timed ? formatTime(booking.at) : m.exams_time_tbc();
		return [time, booking.room].filter((fact) => !!fact) as string[];
	}

	function callFacts(call: ExamCall, twins: Set<string>): string[] {
		return [
			twins.has(call.slug) ? callLabel(call.description, call.title) : null,
			call.date && call.timed ? formatTime(call.date) : null,
			callState(call, now).window
		].filter((fact) => !!fact) as string[];
	}

	/*
	 * With a booking among them, the course's calls count apart from it: "1 to book · 1 booked",
	 * where a call whose registrations closed is not one to book.
	 */
	function counts(group: CourseCalls, rows: readonly CourseRow[]): string[] {
		const bookings = rows.filter((row) => row.type === 'booking').length;
		if (bookings === 0) return [m.exams_calls_count({ count: group.calls.length })];
		const toBook = group.calls.filter((call) => windowStatus(call, now) !== 'closed').length;
		return [
			toBook > 0 ? m.exams_to_book_count({ count: toBook }) : null,
			m.exams_booked_count({ count: bookings })
		].filter((fact) => fact !== null);
	}
</script>

<!--
	The course is the group's heading, which moving from link to link skips: each row says it too,
	for screen readers only.
-->
{#snippet course(title: string)}
	<span class="sr-only">{title},</span>
{/snippet}

{#snippet closing()}<span class="closing">{m.exams_status_closing()}</span>{/snippet}
{#snippet isBooked()}<span class="booked">{m.exams_booked_chip()}</span>{/snippet}

<div class="groups">
	{#each groups as group (group.key)}
		{@const twins = sameDayCalls(group.calls)}
		{@const name = group.title || m.exams_call_unknown()}
		{@const rows = courseRows(group, booked)}
		<ListGroup
			title={name}
			description={[...(group.code ? [group.code] : []), ...counts(group, rows)]}
			level={2}
			size="sm"
		>
			{#each rows as row (row.id)}
				{#if row.type === 'call'}
					{@const call = row.call}
					<!-- What is so of a call leads its line, as "Booked" does; the arrow keeps the row's end. -->
					{#snippet line()}
						<Pieces
							parts={[
								...(callState(call, now).status === 'warning' ? [{ text: closing }] : []),
								...callFacts(call, twins)
							]}
						/>
					{/snippet}
					<ListRow
						title={callKindLabel(call.kind, call.callType)}
						description={line}
						href={href(call)}
						selected={call.slug === selected}
						lines={3}
						chevron={!beside}
					>
						{#snippet leading()}
							{@render course(name)}
							{#if call.date}
								<DateBadge
									date={call.date}
									weekday
									tone={windowStatus(call, now) === 'open' ? 'accent' : 'neutral'}
								/>
							{/if}
						{/snippet}
					</ListRow>
				{:else}
					{@const booking = row.booking}
					<!-- Three lines, one per fact: WebKit counts each fact as a line, and cut the time short. -->
					{#snippet line()}
						<Pieces parts={[{ text: isBooked }, ...bookedFacts(booking)]} />
					{/snippet}
					<ListRow
						title={callKindLabel(booking.kind, booking.callType)}
						description={line}
						href={bookingHref(booking.slug)}
						selected={booking.slug === selected}
						lines={3}
						chevron={!beside}
					>
						{#snippet leading()}
							{@render course(name)}
							{#if booking.at}<DateBadge date={booking.at} weekday tone="neutral" />{/if}
						{/snippet}
					</ListRow>
				{/if}
			{/each}
		</ListGroup>
	{/each}
</div>

<style>
	.groups {
		display: grid;
		gap: var(--sp-4);
	}

	.booked,
	.closing {
		font-weight: 600;
	}

	.booked {
		color: var(--success);
	}

	.closing {
		color: var(--warning);
	}
</style>
