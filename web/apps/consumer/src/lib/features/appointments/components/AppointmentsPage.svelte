<script lang="ts">
	import { goto } from '$app/navigation';
	import IconCalendarPlus from '~icons/ph/calendar-plus';
	import IconHeadset from '~icons/ph/headset-duotone';
	import IconVideoCamera from '~icons/ph/video-camera';
	import { now } from '#lib/data/clock.svelte.ts';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { romeDate } from '#lib/format/rome.ts';
	import SwipeTabs from '#lib/features/services/components/SwipeTabs.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import ReloadButton from '#lib/features/services/components/ReloadButton.svelte';
	import { pageKey } from '#lib/features/services/pageKey.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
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
	import Sections from '#lib/ui/Sections.svelte';
	import { displayName, serviceSection } from '../directory.ts';
	import { sectionLabels, shortWhen } from '../format.ts';
	import { directoryHref, reservationHref } from '../links.ts';
	import { split, type Reservation } from '../reservation.ts';
	import { syncReservations } from '../reservations.ts';
	import { useReservations } from '../useReservations.svelte.ts';
	import ReservationPage from './ReservationPage.svelte';

	interface Props {
		/** The appointment open over the list, from its address; on a phone it is a page of its own. */
		code?: string;
	}

	let { code }: Props = $props();

	const reservations = useReservations();

	const time = $derived(now.current.getTime());

	const lists = $derived(split(reservations.data ?? [], time));
	const loaded = $derived(reservations.data !== undefined);
	const empty = $derived(loaded && lists.upcoming.length === 0 && lists.past.length === 0);
	const gate = new LoadingGate(() => !loaded);

	const subtitle = $derived(
		!loaded
			? undefined
			: lists.upcoming.length > 0
				? m.appointments_upcoming_count({ count: lists.upcoming.length })
				: m.appointments_none_upcoming()
	);
	const ids = $props.id();

	/* Closed, the pane keeps its appointment until it has left the screen. */
	const shown = lastOpen(
		() => code !== undefined,
		() => code
	);
	const order = $derived(
		[...lists.upcoming, ...lists.past].map((reservation) => reservationHref(reservation.code))
	);

	/* The list is kept on the device: reloading asks the portal about each. */
	let checking = $state(false);
	async function reload() {
		const scope = session.current;
		if (!scope || checking) return;
		checking = true;
		try {
			await syncReservations(scope, true);
			await reservations.refresh();
		} finally {
			checking = false;
		}
	}

	pageKey(() => ({
		key: 'n',
		label: m.appointments_book_action(),
		run: () => goto(directoryHref())
	}));
</script>

<!-- An open appointment names the page itself. -->
<svelte:head>
	{#if code === undefined}<title>{m.appointments_title()} · {m.app_name()}</title>{/if}
</svelte:head>

<!-- From 600 px an appointment opens over the list, which stays where it is. -->
{#snippet upcoming()}
	<ul class="cards" role="list" data-sveltekit-reset={compact.current ? undefined : 'false'}>
		{#each lists.upcoming as reservation (reservation.code)}
			<li>{@render card(reservation)}</li>
		{/each}
	</ul>
{/snippet}

{#snippet past()}
	<ul class="cards" role="list" data-sveltekit-reset={compact.current ? undefined : 'false'}>
		{#each lists.past as reservation (reservation.code)}
			<li>{@render card(reservation)}</li>
		{/each}
	</ul>
{/snippet}

{#snippet card(reservation: Reservation)}
	{@const ended = reservation.end < time}
	<BookingCard
		href={reservationHref(reservation.code)}
		date={romeDate(reservation.start)}
		past={ended}
		title={displayName(reservation.serviceName)}
		titleLang="it"
		subtitle={sectionLabels[
			serviceSection({ name: reservation.serviceName, group: reservation.serviceGroup })
		]()}
		status={ended ? { label: m.appointments_ended() } : undefined}
		when={shortWhen(reservation, time)}
		place={reservation.webConferenceUrl
			? { label: m.appointments_video_call(), icon: IconVideoCamera }
			: reservation.areaName
				? { label: reservation.areaName, name: true }
				: { label: m.appointments_location_tbc(), pending: true }}
	/>
{/snippet}

<PullToRefresh onrefresh={reload} refreshing={checking}>
	<Page width="dashboard">
		<PageHeader
			title={m.appointments_title()}
			{subtitle}
			back={{ href: shellHref('services'), label: m.shell_services() }}
			loading={!loaded && { eyebrow: false }}
		>
			<!-- From 1024 px up; below, booking is the floating button. -->
			{#snippet actions()}
				<ReloadButton onrefresh={reload} refreshing={checking} disabled={!loaded || empty} />
				{#if expanded.current && !empty}
					<Button
						variant="solid"
						icon={IconCalendarPlus}
						href={directoryHref()}
						aria-keyshortcuts="N"
					>
						{m.appointments_book_action()}
					</Button>
				{/if}
			{/snippet}
		</PageHeader>

		{#if !loaded && reservations.error}
			<ErrorState
				message={errorMessage(reservations.error)}
				onretry={reservations.refresh}
				retrying={reservations.refreshing}
			/>
		{:else if !loaded}
			<section class="group" aria-busy="true" aria-labelledby="{ids}-upcoming">
				<SectionHeader id="{ids}-upcoming" title={m.appointments_upcoming_heading()} />
				<div class="cards">
					{#if gate.visible}<BookingCardSkeleton />{/if}
				</div>
			</section>
		{:else if empty}
			<EmptyState size="page" icon={IconHeadset} title={m.appointments_empty_title()}>
				{#snippet action()}
					<Button variant="solid" icon={IconCalendarPlus} href={directoryHref()}>
						{m.appointments_book_action()}
					</Button>
				{/snippet}
			</EmptyState>
		{:else}
			<SwipeTabs>
				<Sections
					label={m.appointments_title()}
					beside
					sections={[
						{
							id: 'upcoming',
							title: m.appointments_upcoming_heading(),
							count: lists.upcoming.length,
							content: upcoming
						},
						{
							id: 'past',
							title: m.appointments_past_heading(),
							count: lists.past.length,
							content: past
						}
					].filter((section) => section.count > 0)}
				/>
			</SwipeTabs>
		{/if}
		{#if !empty}
			<Fab icon={IconCalendarPlus} label={m.appointments_book_action()} href={directoryHref()} />
		{/if}
	</Page>
</PullToRefresh>

{#if shown.current && !compact.current}
	<ReservationPage code={shown.current} pane={{ open: code !== undefined, items: order }} />
{/if}

<style>
	.group {
		display: grid;
		gap: var(--sp-3);
	}

	/* As many columns as cards wide enough for the place's name fit. */
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr));
		gap: var(--sp-3);
		margin: 0;
		padding: 0;
		list-style: none;
		min-block-size: 132px;
	}

	.cards > li {
		display: grid;
	}
</style>
