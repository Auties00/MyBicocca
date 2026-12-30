<script lang="ts">
	import { goto } from '$app/navigation';
	import IconCalendarPlus from '~icons/ph/calendar-plus';
	import IconCalendarBlank from '~icons/ph/calendar-blank-duotone';
	import { now } from '#lib/data/clock.svelte.ts';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { isOpenCareer } from '#lib/data/careers.ts';
	import CareerTabs from '#lib/features/careers/CareerTabs.svelte';
	import ClosedCareerBanner from '#lib/features/careers/ClosedCareerBanner.svelte';
	import { closingCallCounts } from '#lib/features/careers/counts.svelte.ts';
	import { pageScope } from '#lib/features/careers/scope.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import ReloadButton from '#lib/ui/ReloadButton.svelte';
	import { pageKey } from '#lib/features/services/pageKey.svelte.ts';
	import { shellHref } from '#lib/shell/nav.ts';
	import BookingCard from '#lib/ui/BookingCard.svelte';
	import BookingCardSkeleton from '#lib/ui/BookingCardSkeleton.svelte';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import { lastOpen } from '#lib/ui/lastOpen.svelte.ts';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import Fab from '#lib/ui/Fab.svelte';
	import { compact, expanded } from '#lib/ui/media.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';
	import SectionHeader from '#lib/ui/SectionHeader.svelte';
	import { countdown, kindLabel, weekdayTime } from '../format.ts';
	import { splitBookings, toBooking, type Booking } from '../model.ts';
	import { bookHref, bookingHref } from '../links.ts';
	import { unclearBookings } from '../live.svelte.ts';
	import { bookingsQuery } from '../queries.ts';
	import Sections from '#lib/ui/Sections.svelte';
	import BookingPage from './BookingPage.svelte';
	import PastBookings from './PastBookings.svelte';
	import UnclearBookings from './UnclearBookings.svelte';

	interface Props {
		/** The booking open over the list, from its address; on a phone it is a page of its own. */
		slug?: string;
	}

	let { slug }: Props = $props();

	const scope = $derived(pageScope());
	let allPast = $state(false);
	/* A closed career keeps its bookings, but Esse3's bookable calls of it are never offered. */
	const closed = $derived(scope !== undefined && !isOpenCareer(scope.career));
	const several = $derived((scope?.account.careers.length ?? 0) > 1);
	const closing = closingCallCounts();
	const bookings = query(() => scope && bookingsQuery(scope));
	const unclear = unclearBookings(() => scope, bookings);

	const all = $derived(
		(bookings.data ?? []).map(toBooking).filter((b): b is Booking => b !== undefined)
	);
	const split = $derived(splitBookings(all, now.current));
	const gate = new LoadingGate(() => bookings.status === 'pending');

	/* How soon, for the next week or so; today's in the accent. */
	function soon(booking: Booking) {
		const label = booking.at && countdown(booking.at, now.current);
		if (!label) return undefined;
		const today = booking.at?.toDateString() === now.current.toDateString();
		return { label, tone: today ? ('accent' as const) : ('neutral' as const) };
	}

	const subtitle = $derived(
		bookings.data === undefined
			? undefined
			: split.upcoming.length > 0
				? m.exams_upcoming_count({ count: split.upcoming.length })
				: m.exams_none_scheduled()
	);
	/* The empty and the error state carry the page's one action; the header doesn't add another. */
	const empty = $derived(bookings.data !== undefined && split.upcoming.length === 0);
	const updatedAt = $derived(bookings.updatedAt ? new Date(bookings.updatedAt) : undefined);

	/* Closed, the pane keeps its booking until it has left the screen. */
	const shown = lastOpen(
		() => slug !== undefined,
		() => slug
	);
	const order = $derived(
		[...split.upcoming, ...split.past].map((booking) => bookingHref(booking.slug))
	);

	const canBook = $derived(!closed && bookings.status !== 'error');
	pageKey(() => canBook && { key: 'n', label: m.exams_book_action(), run: () => goto(bookHref()) });
</script>

<!-- An open booking names the page itself. -->
<svelte:head>
	{#if slug === undefined}<title>{m.exams_title()} · {m.app_name()}</title>{/if}
</svelte:head>

{#snippet careers()}
	{#if scope}
		<CareerTabs career={scope.career} base={shellHref('services/exams')} counts={closing.counts} />
	{/if}
{/snippet}

<PullToRefresh onrefresh={bookings.refresh} refreshing={bookings.refreshing}>
	<Page width="dashboard">
		<PageHeader
			title={m.exams_title()}
			{subtitle}
			back={{ href: shellHref('services'), label: m.exams_services() }}
			loading={bookings.data === undefined &&
				bookings.status === 'pending' && { eyebrow: false, title: 1 }}
			meta={several ? careers : undefined}
			pinMeta
		>
			{#snippet actions()}
				<ReloadButton
					onrefresh={bookings.refresh}
					refreshing={bookings.refreshing}
					disabled={bookings.data === undefined}
				/>
				{#if (closed || !empty) && bookings.status !== 'error' && expanded.current}
					<Button
						variant="solid"
						icon={IconCalendarPlus}
						href={bookHref()}
						aria-keyshortcuts="N"
						unavailable={closed ? m.common_career_closed_action() : undefined}
					>
						{m.exams_book_action()}
					</Button>
				{/if}
			{/snippet}
		</PageHeader>

		<UnclearBookings {unclear} />

		{#if closed && scope}
			<ClosedCareerBanner
				career={scope.career}
				message={m.common_career_closed_exams()}
				base={shellHref('services/exams')}
			/>
		{/if}

		{#if bookings.error && bookings.data}
			<ErrorState
				variant="stale"
				message={errorMessage(bookings.error)}
				{updatedAt}
				onretry={bookings.refresh}
				retrying={bookings.refreshing}
			/>
		{/if}

		{#if bookings.status === 'error' && bookings.error}
			<ErrorState
				title={m.exams_bookings_failed()}
				message={errorMessage(bookings.error)}
				onretry={bookings.refresh}
				retrying={bookings.refreshing}
			/>
		{:else if bookings.data === undefined}
			<section class="upcoming loading" aria-busy="true" aria-label={m.exams_upcoming_heading()}>
				<SectionHeader title={m.exams_upcoming_heading()} />
				<div class="cards">
					{#if gate.visible}
						<BookingCardSkeleton />
						<BookingCardSkeleton />
					{/if}
				</div>
			</section>
		{:else}
			<Sections
				label={m.exams_title()}
				beside
				sections={[
					{
						id: 'upcoming',
						title: m.exams_upcoming_heading(),
						count: split.upcoming.length,
						content: upcoming
					},
					...(split.past.length > 0
						? [
								{
									id: 'past',
									title: m.exams_past_heading(),
									count: split.past.length,
									content: past
								}
							]
						: [])
				]}
			/>
		{/if}
		{#if (closed || !empty) && bookings.status !== 'error'}
			<Fab
				icon={IconCalendarPlus}
				label={m.exams_book_action()}
				href={bookHref()}
				unavailable={closed ? m.common_career_closed_action() : undefined}
			/>
		{/if}
	</Page>
</PullToRefresh>

{#if shown.current && !compact.current}
	{#key scope?.career.id}
		<BookingPage slug={shown.current} pane={{ open: slug !== undefined, items: order }} />
	{/key}
{/if}

{#snippet past()}
	<PastBookings bookings={split.past} bind:expanded={allPast} />
{/snippet}

{#snippet upcoming()}
	{#if split.upcoming.length > 0}
		<div class="upcoming">
			<!-- From 600 px a booking opens over the list, which stays where it is. -->
			<ul class="cards" role="list" data-sveltekit-reset={compact.current ? undefined : 'false'}>
				{#each split.upcoming as booking (booking.slug)}
					<li>
						<BookingCard
							href={bookingHref(booking.slug)}
							date={booking.at ?? undefined}
							title={booking.title || m.exams_kind_unknown()}
							subtitle={kindLabel(booking.kind, booking.callType)}
							status={soon(booking)}
							when={booking.at ? weekdayTime(booking.at, booking.timed) : m.exams_time_tbc()}
							place={booking.room
								? { label: booking.room, name: true }
								: { label: m.exams_room_tbc(), pending: true }}
						/>
					</li>
				{/each}
			</ul>
		</div>
	{:else}
		<EmptyState
			size={closed ? 'section' : 'page'}
			icon={IconCalendarBlank}
			title={m.exams_empty_title()}
		>
			{#snippet action()}
				{#if !closed}
					<Button variant="solid" icon={IconCalendarPlus} href={bookHref()}>
						{m.exams_book_action()}
					</Button>
				{/if}
			{/snippet}
		</EmptyState>
	{/if}
{/snippet}

<style>
	.loading {
		max-inline-size: var(--w-reading);
	}

	.upcoming {
		display: grid;
		gap: var(--sp-4);
		container-type: inline-size;
	}

	.cards {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-3);
		margin: 0;
		padding: 0;
		list-style: none;
		min-block-size: 132px;
	}

	.cards > li {
		display: grid;
	}

	/* Two cards a row only where each keeps its title and its date on one line. */
	@container (width >= 720px) {
		.cards {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
