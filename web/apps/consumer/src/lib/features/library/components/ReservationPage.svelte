<script lang="ts">
	import IconArmchair from '~icons/ph/armchair';
	import IconBank from '~icons/ph/bank';
	import IconCalendarPlus from '~icons/ph/calendar-plus';
	import IconCalendarX from '~icons/ph/calendar-x-duotone';
	import IconCalendarSlash from '~icons/ph/calendar-slash';
	import IconCheckCircle from '~icons/ph/check-circle';
	import IconEnded from '~icons/ph/check-circle-fill';
	import IconClock from '~icons/ph/clock';
	import IconEnvelope from '~icons/ph/envelope-simple';
	import IconMapTrifold from '~icons/ph/map-trifold';
	import IconNote from '~icons/ph/note';
	import IconQrCode from '~icons/ph/qr-code';
	import { Clock } from '#lib/data/clock.svelte.ts';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { network } from '#lib/data/network.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { systemEventIds, systemEventUid } from '#lib/features/calendars/model.ts';
	import { findBuilding } from '#lib/features/map/catalog.ts';
	import { buildingHref } from '#lib/features/map/links.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { canScanQr } from '#lib/qr/camera.ts';
	import ActionBar from '#lib/ui/ActionBar.svelte';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import Facts, { type Fact } from '#lib/ui/Facts.svelte';
	import { saveCalendarEvent } from '#lib/ui/files.ts';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import { compact } from '#lib/ui/media.ts';
	import Outcome from '#lib/ui/Outcome.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import StatusChip from '#lib/ui/StatusChip.svelte';
	import { bookingBuilding, bookingPlace } from '../catalog.ts';
	import {
		bookingDay,
		bookingStatus,
		bookingTime,
		bookingZoneName,
		dayAndTime,
		seatLabel,
		whenLong
	} from '../format.ts';
	import { bookingsHref, loginHref, reservationHref } from '../links.ts';
	import { letterKey } from '#lib/ui/letterKey.svelte.ts';
	import { linkedReservations } from '../live.svelte.ts';
	import LinkUnanswered from './LinkUnanswered.svelte';
	import {
		CHECK_IN_LEAD_MINUTES,
		checkInOpensAt,
		checkInPhase,
		toReservation,
		type Reservation
	} from '../model.ts';
	import { cancelBooking, writeFailure } from '../writes.ts';
	import CheckInDialog from './CheckInDialog.svelte';

	interface Props {
		id: number;
		/** In the pane over the lists (`BookingPane`), which has the title and the way out. */
		docked?: boolean;
		onclose?: () => void;
	}

	let { id, docked = false, onclose }: Props = $props();

	const clock = new Clock(30_000);
	const own = linkedReservations();
	const reservations = own.reservations;
	const link = $derived(own.link);

	const found = $derived.by(() => {
		for (const wire of reservations.data ?? []) {
			if (wire.reservationId === id) return toReservation(wire) ?? undefined;
		}
		return undefined;
	});

	/* Kept after the list drops it, so the outcome reads in place. */
	let cancelled = $state<Reservation>();
	/* Recorded here, before the list reloads with it. */
	let checkedInHere = $state(false);
	let confirming = $state(false);
	let checkInDialog = $state<ReturnType<typeof CheckInDialog>>();
	let cancelling = $state(false);
	let canScan = $state(false);
	let checkInStatus = $state<HTMLElement>();

	$effect(() => {
		void canScanQr().then((supported) => (canScan = supported));
	});

	const reservation = $derived(cancelled ? undefined : found);
	const shown = $derived(reservation ?? cancelled);
	const now = $derived(clock.now);
	const phase = $derived(reservation ? checkInPhase(reservation, now) : 'ended');
	const checkedIn = $derived(checkedInHere || reservation?.checkedIn === true);
	/*
	 * Affluences' `validated` is read as attendance, which no live booking has confirmed yet: while
	 * the window is open, checking in again stays possible rather than locked away on a misreading.
	 */
	const checkInAgain = $derived(checkedIn && !checkedInHere && phase === 'open');
	const gate = new LoadingGate(() => reservations.data === undefined && !reservations.error);
	const loading = $derived(
		!cancelled &&
			!own.unanswered &&
			!(link && !link.auth) &&
			reservations.data === undefined &&
			!reservations.error
	);

	const facts = $derived.by((): Fact[] => {
		if (!reservation) return [];
		const joined = (...parts: (string | null | undefined | false)[]) =>
			parts.filter(Boolean).join(' · ');
		return [
			{
				label: m.library_fact_library(),
				value: joined(reservation.library, bookingPlace(reservation)),
				icon: IconBank
			},
			{
				label: m.library_fact_seat(),
				value: joined(
					seatLabel(reservation.seatShort),
					bookingZoneName(reservation),
					reservation.outlet && m.library_power_outlet()
				),
				icon: IconArmchair
			},
			{
				label: m.library_fact_when(),
				value: joined(bookingDay(reservation.start, now), bookingTime(reservation)),
				icon: IconClock
			},
			...(reservation.note
				? [{ label: m.library_fact_note(), value: reservation.note, icon: IconNote }]
				: [])
		];
	});
	const building = $derived.by(() => {
		const reference = reservation && bookingBuilding(reservation);
		return reference ? findBuilding(reference) : undefined;
	});

	const hint = $derived.by(() => {
		// While it's open the button and its dialog say the rest.
		if (!reservation || phase === 'open' || checkedIn) return '';
		if (phase === 'early') {
			return m.library_verification_opens({
				when: dayAndTime(checkInOpensAt(reservation), now),
				minutes: CHECK_IN_LEAD_MINUTES
			});
		}
		return '';
	});

	async function cancel() {
		const scope = session.current;
		const token = reservation?.cancellationToken;
		if (!scope || !reservation || !token) return;
		cancelling = true;
		try {
			await cancelBooking(scope, token);
			cancelled = reservation;
		} finally {
			cancelling = false;
		}
	}

	letterKey({
		key: 'v',
		label: m.library_check_in,
		when: () => phase === 'open' && !checkedIn,
		under: () => (docked ? 1 : 0),
		run: () => checkInDialog?.show()
	});

	function checkedInNow() {
		checkedInHere = true;
		// The button that opened the dialog is gone: focus the news instead.
		requestAnimationFrame(() => checkInStatus?.focus());
	}

	function addToCalendar() {
		if (!reservation) return;
		saveCalendarEvent(
			{
				uid: systemEventUid(systemEventIds.library(reservation.id)),
				title: `${reservation.library} · ${reservation.seatShort}`,
				start: reservation.startsAt,
				end: reservation.endsAt,
				location: reservation.place
					? `${reservation.library}, ${reservation.place}`
					: reservation.library,
				description: reservation.code ? `${m.library_fact_code()}: ${reservation.code}` : null
			},
			m.library_ics_filename()
		);
	}

	function guard(event: BeforeUnloadEvent) {
		if (cancelling) event.preventDefault();
	}
</script>

<svelte:head>
	{#if !docked}
		<title>{m.library_reservation_details()} · {m.library_title()} · {m.app_name()}</title>
	{/if}
</svelte:head>

<svelte:window onbeforeunload={guard} />

<!-- In the header's own row, which phones keep in the page too. -->
{#snippet status()}
	{#if reservation}
		<StatusChip
			status={phase === 'ended' ? 'neutral' : 'accent'}
			icon={phase === 'ended' ? IconEnded : undefined}
			label={bookingStatus(reservation, now)}
		/>
	{:else}
		<div class="chip-place" aria-hidden="true"></div>
	{/if}
{/snippet}

{#snippet back()}
	{#if docked}
		<Button variant="solid" onclick={onclose}>{m.library_go_to_bookings()}</Button>
	{:else}
		<Button variant="solid" href={bookingsHref()}>{m.library_go_to_bookings()}</Button>
	{/if}
{/snippet}

{#snippet booking()}
	{#if cancelled}
		<Outcome icon={IconCalendarX} tone="neutral" title={m.library_cancelled_title()}>
			{#snippet actions()}{@render back()}{/snippet}
		</Outcome>
	{:else if link === undefined && own.unanswered}
		<LinkUnanswered />
	{:else if link && !link.auth && !reservations.data}
		<EmptyState
			size="page"
			icon={IconCalendarX}
			title={m.library_verify_email()}
			body={m.library_verify_email_body()}
		>
			{#snippet action()}
				<Button variant="solid" href={loginHref(reservationHref(id))}>
					{m.library_sign_in()}
				</Button>
			{/snippet}
		</EmptyState>
	{:else if reservations.error && !reservations.data}
		<ErrorState
			title={m.library_bookings_failed()}
			message={errorMessage(reservations.error)}
			onretry={reservations.refresh}
			retrying={reservations.refreshing}
		/>
	{:else if reservations.data === undefined}
		<div class="layout" role="status" aria-busy="true" aria-label={m.library_reservation()}>
			<div class="column">
				{#if gate.visible}
					<Skeleton variant="block" height="6.5rem" radius="var(--r-lg)" />
					<Skeleton variant="block" height="12rem" radius="var(--r-lg)" />
				{/if}
			</div>
		</div>
	{:else if !reservation}
		<EmptyState
			size="page"
			icon={IconCalendarX}
			title={m.library_reservation_not_found_title()}
			body={m.library_reservation_not_found_body()}
		>
			{#snippet action()}{@render back()}{/snippet}
		</EmptyState>
	{:else}
		{#if reservations.error}
			<ErrorState
				variant="stale"
				message={errorMessage(reservations.error)}
				updatedAt={reservations.updatedAt ? new Date(reservations.updatedAt) : undefined}
				onretry={reservations.refresh}
				retrying={reservations.refreshing}
			/>
		{/if}

		<div class={['layout', { ended: phase === 'ended' }]}>
			<div class="column">
				{#if reservation.state === 'awaiting' && phase !== 'ended'}
					<Banner
						tone="info"
						icon={IconEnvelope}
						title={m.library_awaiting()}
						message={m.library_awaiting_body()}
					/>
				{/if}
				{#if reservation.code}
					<dl class="ticket">
						<dt>{m.library_fact_code()}</dt>
						<dd translate="no">{reservation.code}</dd>
					</dl>
				{/if}
				<Facts items={facts} label={m.library_reservation()} />
			</div>

			<div class="side">
				<!-- A booking that is over is only looked at. -->
				{#if phase !== 'ended'}
					{#snippet said()}
						{#if hint || checkedIn}
							<p class="hint" role="status" tabindex="-1" bind:this={checkInStatus}>
								{#if checkedIn}<IconCheckCircle aria-hidden="true" />{/if}
								<span>
									{#if checkedIn}<strong>{m.library_checked_in()}</strong>{/if}
									{hint}
								</span>
							</p>
						{/if}
					{/snippet}
					{#snippet above()}<div class="above">{@render said()}</div>{/snippet}
					{#snippet checkIn()}
						{#if !checkedIn}
							<Button
								variant="solid"
								size="lg"
								full
								icon={IconQrCode}
								disabled={phase !== 'open'}
								aria-keyshortcuts="V"
								onclick={() => checkInDialog?.show()}
							>
								{m.library_check_in()}
							</Button>
						{:else if checkInAgain}
							<Button size="lg" full icon={IconQrCode} onclick={() => checkInDialog?.show()}>
								{m.library_check_in_again()}
							</Button>
						{/if}
					{/snippet}
					{#if compact.current && phase === 'open' && !checkedIn}
						<!-- While one can check in, that stays at hand above the tab bar, as Android pins it. -->
						<ActionBar
							label={m.library_check_in()}
							alone={!hint}
							notice={hint ? above : undefined}
							actions={checkIn}
						/>
					{:else}
						<section class="check-in" aria-label={m.library_check_in()}>
							{@render said()}
							{@render checkIn()}
						</section>
					{/if}
				{/if}
				{#if building || phase !== 'ended'}
					<ListGroup label={m.library_booking_actions()}>
						{#if building}
							<ListRow
								icon={IconMapTrifold}
								title={m.library_show_on_map()}
								href={buildingHref(building.code)}
							/>
						{/if}
						{#if phase !== 'ended'}
							<ListRow
								icon={IconCalendarPlus}
								title={m.library_add_calendar()}
								onclick={addToCalendar}
							/>
							{#if reservation.cancellationToken}
								<ListRow
									icon={IconCalendarSlash}
									iconTone="danger"
									title={m.library_cancel()}
									disabled={!network.online}
									onclick={() => (confirming = true)}
								/>
							{/if}
						{/if}
					</ListGroup>
				{/if}
				{#if phase !== 'ended'}
					{#if !reservation.cancellationToken}
						<p class="hint">{m.library_cancel_unavailable()}</p>
					{:else if !network.online}
						<p class="hint">{m.common_offline_action()}</p>
					{/if}
				{/if}
			</div>
		</div>
	{/if}
{/snippet}

{#if docked}
	<div class="docked">
		{#if loading || reservation}<div class="status">{@render status()}</div>{/if}
		{@render booking()}
	</div>
{:else}
	<PullToRefresh onrefresh={reservations.refresh} refreshing={reservations.refreshing}>
		<Page width="dashboard">
			<PageHeader
				title={m.library_reservation_details()}
				back={{ href: bookingsHref(), label: m.library_my_bookings() }}
				meta={loading || reservation ? status : undefined}
				loading={loading && { eyebrow: false, subtitle: false }}
			/>
			{@render booking()}
		</Page>
	</PullToRefresh>
{/if}

{#if link}
	<CheckInDialog bind:this={checkInDialog} {link} {canScan} ondone={checkedInNow} />
{/if}

<ConfirmDialog
	bind:open={confirming}
	title={m.library_cancel_confirmation()}
	message={shown
		? m.library_confirm_cancel({
				seat: seatLabel(shown.seatShort),
				library: shown.library,
				when: whenLong(shown.start, shown.end, true)
			})
		: ''}
	confirmLabel={m.library_cancel()}
	cancelLabel={m.library_keep()}
	tone="danger"
	onconfirm={cancel}
	errorMessage={writeFailure(m.library_cancellation_failed)}
/>

<style>
	.layout {
		display: flex;
		flex-direction: column;
		gap: var(--sp-4);
		max-inline-size: var(--w-reading);
	}

	.column,
	.side {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-content: start;
		align-items: start;
		gap: var(--sp-4);
	}

	.docked {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-4);
	}

	.status {
		display: flex;
	}

	/* One column: the way in comes right after the facts, and what else can be done after it. */
	.side {
		display: contents;
	}

	/* Wide: the code to show at the desk and the facts on the left, what to do beside them. */
	@container page (width >= 860px) {
		.layout:not(.ended) {
			display: grid;
			align-items: start;
			grid-template-columns: minmax(0, 1fr) minmax(300px, 380px);
			column-gap: var(--page-gap);
			max-inline-size: none;
		}

		.layout:not(.ended) > .side {
			display: grid;
		}
	}

	.chip-place {
		block-size: 26px;
	}

	.ticket {
		display: grid;
		justify-items: center;
		gap: 4px;
		margin: 0;
		padding: var(--sp-5);
		border-radius: var(--r-lg);
		background: var(--container);
		color: var(--on-container);
		box-shadow: var(--inner-light);
		text-align: center;
	}

	/* Over: the code is of no more use at the desk. */
	.ended .ticket {
		background: var(--surface-sunken);
		box-shadow: none;
		color: var(--text-muted);
	}

	.ticket dt {
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
		opacity: 0.75;
	}

	/* The code the library asks for, read from across the desk. */
	.ticket dd {
		margin: 0;
		font: 650 2.25rem / 1.1 var(--font-ui);
		font-variant-numeric: tabular-nums slashed-zero;
		letter-spacing: 0.12em;
		/* The last letter's own spacing, given back on the other side. */
		margin-inline-end: -0.12em;
		overflow-wrap: anywhere;
	}

	.check-in {
		display: grid;
		gap: var(--sp-3);
		padding: var(--sp-4);
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1), var(--inner-light);
	}

	.above {
		padding: 14px 16px 2px;
	}

	.hint {
		display: flex;
		align-items: flex-start;
		gap: 8px;
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
		outline: none;
	}

	.hint :global(svg) {
		flex-shrink: 0;
		inline-size: 20px;
		block-size: 20px;
		color: var(--success);
	}

	.hint strong {
		margin-inline-end: 4px;
		color: var(--success);
	}
</style>
