<script lang="ts">
	import IconArmchair from '~icons/ph/armchair-duotone';
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconEnvelope from '~icons/ph/envelope-simple-open-duotone';
	import { SvelteSet } from 'svelte/reactivity';
	import { Clock } from '#lib/data/clock.svelte.ts';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { canScanQr } from '#lib/qr/camera.ts';
	import Banner from '#lib/ui/Banner.svelte';
	import BookingCardSkeleton from '#lib/ui/BookingCardSkeleton.svelte';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import { compact, expanded } from '#lib/ui/media.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';
	import Sections from '#lib/ui/Sections.svelte';
	import { expectedBookings, rememberBookings } from '../bookingCount.ts';
	import { bookingsHref, homeHref, librariesHref, loginHref, reservationHref } from '../links.ts';
	import { linkedReservations, unclearBookings } from '../live.svelte.ts';
	import {
		activeReservations,
		checkInPhase,
		pastReservations,
		type Reservation
	} from '../model.ts';
	import BookingItem from './BookingItem.svelte';
	import BookingPane from './BookingPane.svelte';
	import CheckInCard from './CheckInCard.svelte';
	import CheckInDialog from './CheckInDialog.svelte';
	import LibraryMenu from './LibraryMenu.svelte';
	import LinkUnanswered from './LinkUnanswered.svelte';
	import UnclearBookings from './UnclearBookings.svelte';

	interface Props {
		/** The booking open in the pane, from the address; on phones it has a page of its own. */
		open?: number;
	}

	let { open }: Props = $props();

	const clock = new Clock(30_000);
	const own = linkedReservations();
	const unclear = unclearBookings(own);
	const reservations = own.reservations;
	const link = $derived(own.link);
	const unanswered = $derived(own.unanswered);
	const accountId = $derived(session.current?.account.id);

	const active = $derived(
		reservations.data ? activeReservations(reservations.data, clock.now) : undefined
	);
	/* The ones the library takes a check-in for come first, each with its check-in. */
	const live = $derived(active?.filter((item) => checkInPhase(item, clock.now) === 'open') ?? []);
	const later = $derived(active?.filter((item) => !live.includes(item)) ?? []);
	const past = $derived(reservations.data ? pastReservations(reservations.data, clock.now) : []);

	const expected = $derived((accountId && expectedBookings(accountId)) || 1);
	$effect(() => {
		if (accountId && active) rememberBookings(accountId, active.length);
	});
	const gate = new LoadingGate(() => reservations.data === undefined && !reservations.error);

	const signedOut = $derived(link !== undefined && !link.auth);
	const loading = $derived(
		!signedOut && !unanswered && reservations.data === undefined && !reservations.error
	);
	const subtitle = $derived(
		active === undefined
			? undefined
			: active.length === 0
				? m.library_bookings_none_scheduled()
				: m.library_bookings_scheduled_count({ count: active.length })
	);

	/* Without the bookings the page says why, in place of the pane. */
	const opened = $derived(
		link === undefined || (!reservations.data && (signedOut || reservations.error || unanswered))
			? undefined
			: open
	);
	const ids = $derived([...live, ...later, ...past].map((reservation) => reservation.id));
	/* The pane lies over the lists, which keep their place and the focus for when it goes. */
	const keep = $derived(compact.current ? undefined : 'false');
	const afterSignIn = $derived(open === undefined ? bookingsHref() : reservationHref(open));

	let canScan = $state(false);
	$effect(() => {
		void canScanQr().then((supported) => (canScan = supported));
	});

	let dialog = $state<ReturnType<typeof CheckInDialog>>();
	const cards = $state<Record<number, ReturnType<typeof CheckInCard> | undefined>>({});
	/* Recorded here, before the list reloads with it. */
	const checkedInHere = new SvelteSet<number>();
	let checking = $state<Reservation>();

	function checkIn(reservation: Reservation) {
		checking = reservation;
		dialog?.show();
	}

	function checkedIn() {
		const id = checking?.id;
		if (id === undefined) return;
		checkedInHere.add(id);
		requestAnimationFrame(() => cards[id]?.focusNews());
	}

	/* Spins for a refresh the student asked for. */
	let refreshing = $state(false);

	async function refresh() {
		refreshing = true;
		try {
			await reservations.refresh();
		} finally {
			refreshing = false;
		}
	}
</script>

<svelte:head>
	<title
		>{opened === undefined ? m.library_my_bookings() : m.library_reservation_details()} · {m.library_title()}
		· {m.app_name()}</title
	>
</svelte:head>

{#snippet upcoming()}
	{#if active?.length === 0}
		<EmptyState icon={IconArmchair} title={m.library_no_bookings()}>
			{#snippet action()}
				<Button variant="solid" href={librariesHref()}>{m.library_book()}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<ul class="bookings" role="list" data-sveltekit-reset={keep}>
			{#each live as reservation (reservation.id)}
				<li>
					<CheckInCard
						bind:this={cards[reservation.id]}
						{reservation}
						now={clock.now}
						checkedInHere={checkedInHere.has(reservation.id)}
						oncheckin={() => checkIn(reservation)}
					/>
				</li>
			{/each}
			{#each later as reservation (reservation.id)}
				<li><BookingItem {reservation} now={clock.now} /></li>
			{/each}
		</ul>
	{/if}
{/snippet}

{#snippet history()}
	{#if past.length === 0}
		<EmptyState icon={IconArmchair} tone="neutral" title={m.library_no_past_bookings()} />
	{:else}
		<ul class="bookings" role="list" data-sveltekit-reset={keep}>
			{#each past as reservation (reservation.id)}
				<li><BookingItem {reservation} now={clock.now} /></li>
			{/each}
		</ul>
	{/if}
{/snippet}

<!-- Below 1024 px a pull refreshes, in place of the button. -->
<PullToRefresh onrefresh={refresh} {refreshing}>
	<Page width="dashboard">
		<PageHeader
			title={m.library_my_bookings()}
			{subtitle}
			back={{ href: homeHref(), label: m.library_title() }}
			loading={loading && { eyebrow: false }}
			iconActions
		>
			{#snippet actions()}
				{#if expanded.current && !signedOut}
					<IconButton
						icon={IconArrowClockwise}
						label={m.common_refresh()}
						variant="outline"
						loading={refreshing}
						onclick={refresh}
					/>
				{/if}
				{#if !compact.current}<LibraryMenu {link} />{/if}
			{/snippet}
		</PageHeader>

		<UnclearBookings sent={unclear.sent} />

		{#if link?.expired && active}
			<Banner tone="warning" message={m.library_session_expired()}>
				{#snippet actions()}
					<Button size="sm" variant="solid" href={loginHref(afterSignIn)}>
						{m.library_verify()}
					</Button>
				{/snippet}
			</Banner>
		{/if}
		{#if signedOut && !(link?.expired && active)}
			<EmptyState
				size="page"
				icon={IconEnvelope}
				title={link?.expired ? m.library_link_expired_title() : m.library_verify_email()}
				body={m.library_verify_email_body()}
			>
				{#snippet action()}
					<Button variant="solid" href={loginHref(afterSignIn)}>{m.library_sign_in()}</Button>
				{/snippet}
			</EmptyState>
		{:else if reservations.error && !reservations.data}
			<ErrorState
				title={m.library_bookings_failed()}
				message={errorMessage(reservations.error)}
				onretry={refresh}
				retrying={refreshing}
			/>
		{:else if link === undefined && unanswered}
			<LinkUnanswered />
		{:else if active === undefined}
			<ul class="bookings" aria-busy="true" aria-label={m.library_syncing()}>
				{#each { length: expected }, index (index)}
					<li class={{ hidden: !gate.visible }}><BookingCardSkeleton /></li>
				{/each}
			</ul>
		{:else}
			{#if reservations.error && !signedOut}
				<ErrorState
					variant="stale"
					message={errorMessage(reservations.error)}
					updatedAt={reservations.updatedAt ? new Date(reservations.updatedAt) : undefined}
					onretry={refresh}
					retrying={refreshing}
				/>
			{/if}
			<!-- An empty first section passes no count: it still opens first, with its way to book. -->
			<Sections
				label={m.library_my_bookings()}
				beside
				sections={[
					{
						id: 'upcoming',
						title: m.library_bookings_upcoming(),
						count: active.length || undefined,
						content: upcoming
					},
					{
						id: 'history',
						title: m.library_bookings_history(),
						count: past.length || undefined,
						content: history
					}
				]}
			/>
		{/if}
	</Page>
</PullToRefresh>

<BookingPane id={opened} {ids} />

{#if link}
	<CheckInDialog bind:this={dialog} {link} {canScan} ondone={checkedIn} />
{/if}

<style>
	.bookings {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.bookings > li {
		display: grid;
	}

	/* Holds the skeleton's place before it shows, so nothing moves when it does. */
	.hidden {
		visibility: hidden;
	}
</style>
