<script lang="ts">
	import { untrack } from 'svelte';
	import IconArmchair from '~icons/ph/armchair';
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconBookOpen from '~icons/ph/book-open-text';
	import IconCalendarCheck from '~icons/ph/calendar-check';
	import IconCalendarSlash from '~icons/ph/calendar-slash';
	import IconEnvelope from '~icons/ph/envelope-simple-open';
	import IconUser from '~icons/ph/user-circle';
	import { Clock } from '#lib/data/clock.svelte.ts';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import { compact, expanded } from '#lib/ui/media.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';
	import { expectedBookings, rememberBookings } from '../bookingCount.ts';
	import { preferredCampus, sortForCampus } from '../catalog.ts';
	import {
		accountHref,
		bookHref,
		bookingsHref,
		cancelHref,
		loginHref,
		servicesHref
	} from '../links.ts';
	import { linkedReservations, refreshWhileVisible, unclearBookings } from '../live.svelte.ts';
	import { activeReservations, bookableLibraries } from '../model.ts';
	import { librariesQuery } from '../queries.ts';
	import CancelLinkMenu from './CancelLinkMenu.svelte';
	import HomeCards from './HomeCards.svelte';
	import LibraryList from './LibraryList.svelte';
	import LinkUnanswered from './LinkUnanswered.svelte';
	import NextBooking from './NextBooking.svelte';
	import SectionNote from './SectionNote.svelte';
	import UnclearBookings from './UnclearBookings.svelte';

	const clock = new Clock(30_000);
	const own = linkedReservations();
	const unclear = unclearBookings(own);
	const reservations = own.reservations;
	const libraries = query(() => session.current && librariesQuery(session.current));
	/* Wide pages show how busy the libraries are, not only their names. */
	refreshWhileVisible(() => !compact.current && libraries.refresh());

	const accountId = $derived(session.current?.account.id);
	const link = $derived(own.link);
	const linked = $derived(link?.auth !== undefined);
	const active = $derived(
		(linked || link?.expired) && reservations.data
			? activeReservations(reservations.data, clock.now)
			: undefined
	);
	/* Read once: the libraries never change places under the student. */
	const campus = untrack(() => session.current && preferredCampus(session.current.account));
	const list = $derived(libraries.data && sortForCampus(bookableLibraries(libraries.data), campus));
	const names = $derived(list?.slice(0, 2).map((library) => library.name));
	/* Where the button without a booking leads: the student's own library, unless it is shut. */
	const suggested = $derived(list?.find((library) => library.open) ?? list?.[0]);

	/* The booking's place is held where there was one last time. */
	const awaited = $derived(
		linked &&
			active === undefined &&
			!reservations.error &&
			accountId !== undefined &&
			(expectedBookings(accountId) ?? 0) > 0
	);
	const unknown = $derived(linked && active === undefined && !reservations.error);
	const bookingsFailed = $derived(linked && reservations.error && !reservations.data);
	/* Affluences down: one error for the page, not one for each half. */
	const allFailed = $derived(
		!compact.current &&
			bookingsFailed &&
			libraries.error !== undefined &&
			!libraries.data &&
			reservations.error?.kind === libraries.error.kind
	);
	/* Both kept from the same visit: the libraries' note, with its time, says it for the page. */
	const bothStale = $derived(
		libraries.data !== undefined &&
			reservations.data !== undefined &&
			libraries.error !== undefined &&
			reservations.error?.kind === libraries.error.kind &&
			(reservations.updatedAt ?? 0) > (libraries.updatedAt ?? 0) - 60_000
	);

	$effect(() => {
		if (accountId && active) rememberBookings(accountId, active.length);
	});

	const bookings = $derived.by(() => {
		if (!linked) return m.library_bookings_signed_out();
		if (reservations.refreshing) return m.library_syncing();
		if (active === undefined) {
			return reservations.error ? m.library_bookings_failed() : m.library_syncing();
		}
		return active.length === 0
			? m.library_bookings_none_scheduled()
			: m.library_bookings_scheduled_count({ count: active.length });
	});

	/* Spins for a refresh the student asked for. */
	let refreshing = $state(false);

	async function refresh() {
		refreshing = true;
		try {
			await Promise.all([reservations.refresh(), libraries.refresh()]);
		} finally {
			refreshing = false;
		}
	}
</script>

<svelte:head>
	<title>{m.library_title()} · {m.app_name()}</title>
</svelte:head>

{#snippet rows()}
	<ListGroup label={m.library_title()}>
		<ListRow
			title={m.library_my_bookings()}
			description={bookings}
			icon={IconCalendarCheck}
			href={link === undefined || linked ? bookingsHref() : loginHref(bookingsHref())}
		/>
		<ListRow
			title={m.library_services()}
			description={m.library_services_subtitle()}
			icon={IconBookOpen}
			href={servicesHref()}
		/>
		<!-- On phones the title is in the top bar, and the header's buttons would stand alone. -->
		{#if compact.current}
			<ListRow
				title={m.library_account()}
				description={linked ? (link?.email ?? undefined) : m.library_sign_in()}
				icon={IconUser}
				href={linked ? accountHref() : loginHref()}
			/>
			<ListRow
				title={m.library_cancel_link_title()}
				description={m.library_cancel_link_subtitle()}
				icon={IconCalendarSlash}
				href={cancelHref()}
			/>
		{/if}
	</ListGroup>
{/snippet}

<!-- Wide pages without a booking: a seat stays one press away. -->
{#snippet noBooking()}
	<div class={['invite', { hidden: unknown || (list === undefined && !libraries.error) }]}>
		{#if link !== undefined && !linked}
			<SectionNote
				icon={IconEnvelope}
				tone="accent"
				title={link?.expired ? m.library_link_expired_title() : m.library_verify_email()}
				body={m.library_verify_email_body()}
			>
				{#snippet action()}
					{#if suggested}
						<Button variant="solid" icon={IconArmchair} href={bookHref(suggested.id)}>
							{m.library_book_at({ library: suggested.name })}
						</Button>
					{/if}
					<Button variant={suggested ? 'ghost' : 'tonal'} href={loginHref()}
						>{m.library_verify()}</Button
					>
				{/snippet}
			</SectionNote>
		{:else}
			<SectionNote icon={IconArmchair} title={m.library_no_bookings()}>
				{#snippet action()}
					{#if suggested}
						<Button variant="solid" icon={IconArmchair} href={bookHref(suggested.id)}>
							{m.library_book_at({ library: suggested.name })}
						</Button>
					{/if}
				{/snippet}
			</SectionNote>
		{/if}
	</div>
{/snippet}

{#snippet failure()}
	<ErrorState
		variant={reservations.data ? 'stale' : undefined}
		title={reservations.data ? undefined : m.library_bookings_failed()}
		message={reservations.error ? errorMessage(reservations.error) : ''}
		updatedAt={reservations.updatedAt ? new Date(reservations.updatedAt) : undefined}
		onretry={refresh}
		retrying={refreshing}
	/>
{/snippet}

<!-- Below 1024 px a pull refreshes, in place of the button. -->
<PullToRefresh onrefresh={refresh} {refreshing}>
	<Page width="dashboard">
		<PageHeader
			title={m.library_title()}
			back={{ href: shellHref('services'), label: m.shell_services() }}
			iconActions={linked}
		>
			{#snippet actions()}
				{#if link !== undefined && !compact.current}
					{#if expanded.current}
						<IconButton
							icon={IconArrowClockwise}
							label={m.common_refresh()}
							variant="outline"
							loading={refreshing}
							onclick={refresh}
						/>
					{/if}
					{#if linked}
						<IconButton
							icon={IconUser}
							label={m.library_account()}
							variant="outline"
							href={accountHref()}
						/>
					{:else}
						<Button href={loginHref()}>{m.library_sign_in()}</Button>
					{/if}
					<CancelLinkMenu />
				{/if}
			{/snippet}
		</PageHeader>

		<!-- The link is read from this browser in a moment: until then nothing is drawn that it would move. -->
		<LinkUnanswered />
		<div class={['content', { unread: link === undefined }]} hidden={own.unanswered !== undefined}>
			<UnclearBookings sent={unclear.sent} lead />
			{#if link?.expired && !linked && (active?.length || compact.current)}
				<Banner tone="warning" message={m.library_session_expired()} />
			{/if}

			{#if allFailed && libraries.error}
				<ErrorState
					title={m.library_service_down()}
					message={errorMessage(libraries.error)}
					onretry={refresh}
					retrying={refreshing}
				/>
			{:else}
				<!-- Phones: a tile for the libraries, as on Android. Wider: the libraries themselves. -->
				{#if compact.current}
					<HomeCards {names} next={active?.[0]} {awaited} now={clock.now} />
					{@render rows()}
				{:else}
					<div class="layout">
						<div class="libraries">
							<LibraryList {libraries} {list} onrefresh={refresh} {refreshing} part />
						</div>
						<div class="own">
							<div class="next">
								{#if bookingsFailed}
									{@render failure()}
								{:else if active?.[0] || awaited}
									<NextBooking reservation={active?.[0]} now={clock.now} />
								{:else}
									{@render noBooking()}
								{/if}
							</div>
							{@render rows()}
						</div>
					</div>
				{/if}

				{#if linked && reservations.error && (compact.current || !(bookingsFailed || bothStale))}
					{@render failure()}
				{/if}
			{/if}
		</div>
	</Page>
</PullToRefresh>

<style>
	/* Safari 17 makes an auto row taller than the grid in it, whose last rows then leave the page. */
	.content {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-auto-rows: max-content;
		gap: var(--sp-4);
	}

	.unread {
		visibility: hidden;
	}

	/* Medium: the libraries, then the student's own things under them, two and two. */
	.layout,
	.own {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-items: start;
		gap: var(--sp-4);
	}

	/* The note over them, when they are not of now, keeps its distance. */
	.libraries {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-4);
		min-inline-size: 0;
	}

	.own {
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
	}

	.next,
	.invite {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}

	/* As tall as a booking and as the invitation to book, so the rows under it stay put. */
	.next {
		min-block-size: 13.5rem;
	}

	.hidden {
		visibility: hidden;
	}

	/* Wide: beside the libraries, one under the other. */
	@container page (width >= 56rem) {
		.layout {
			grid-template-columns: minmax(0, 2fr) minmax(18rem, 1fr);
		}

		.own {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
