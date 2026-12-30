<script lang="ts">
	import IconArmchair from '~icons/ph/armchair';
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconAt from '~icons/ph/at';
	import IconBooks from '~icons/ph/books';
	import IconClock from '~icons/ph/clock';
	import IconEnvelope from '~icons/ph/envelope-simple';
	import IconSquares from '~icons/ph/squares-four';
	import type { AffluencesAgreement } from '@mybicocca/data-api/affluences';
	import { tick } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import { network } from '#lib/data/network.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { formatTime } from '#lib/format/dates.ts';
	import type { IsoDate } from '#lib/format/days.ts';
	import { personName } from '#lib/format/names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import Facts, { type Fact } from '#lib/ui/Facts.svelte';
	import Switch from '#lib/ui/Switch.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import type { LibraryLink } from '../account.svelte.ts';
	import { durationLabel, siteDate, whenLong } from '../format.ts';
	import { loginHref } from '../links.ts';
	import type { Seat, Zone } from '../model.ts';
	import { toDataError } from '#lib/data/errors.ts';
	import { SentAlreadyError, type Sent } from '#lib/data/sendOnce.ts';
	import { bookOnce, type BookedSeat } from '../bookings.ts';
	import { asksPhone, bookingFailure, type BookingOutcome } from '../writes.ts';

	interface Props {
		siteId: string;
		library: { name: string; place: string | null };
		zone: Zone;
		seat: Seat;
		/** Whether the seat is still bookable at `start`, as the last load of the free seats says. */
		free: boolean;
		day: IsoDate;
		start: number;
		duration: number;
		link: LibraryLink;
		agreements: readonly AffluencesAgreement[];
		/** The seat step, to pick another seat for the same time. */
		seatsHref: ResolvedPathname;
		/** The booking was sent and not refused; `what` is as it was when sent. */
		onbooked: (outcome: BookingOutcome, what: BookedSeat) => void;
		/** The bookings that got no answer which the student was told of. */
		told: readonly Sent<BookedSeat>[];
		/** Nothing was sent: one is under way elsewhere, or another got no answer. */
		onalready: (already: SentAlreadyError) => void;
		/** The booking failed: the free seats may have changed. */
		onfailed: () => void;
	}

	let {
		siteId,
		library,
		zone,
		seat,
		free,
		day,
		start,
		duration,
		link,
		agreements,
		seatsHref,
		onbooked,
		told,
		onalready,
		onfailed
	}: Props = $props();

	const id = $props.id();
	const startDate = $derived(siteDate(day, start));
	const endDate = $derived(siteDate(day, start + duration));
	const when = $derived(`${whenLong(startDate, endDate)} · ${durationLabel(duration)}`);
	const agreement = $derived(agreements.find((item) => item.mandatoryConsent));
	const terms = $derived(
		agreement?.url && /^https?:\/\//.test(agreement.url) ? agreement.url : undefined
	);
	/* Without a link the university's email books, and Affluences asks it to confirm. */
	const email = $derived((link.auth ? link.email : session.current?.account.username) ?? '');
	const asksNote = $derived(seat.noteRequired || seat.noteLabel !== null);

	let note = $state(personName(session.current?.account.displayName ?? ''));
	let phone = $state('');
	/* Some seats want a number without saying so in the listing: the refusal tells. */
	let phoneAsked = $state(false);
	const phoneNeeded = $derived(seat.phoneRequired || phoneAsked);
	let accepted = $state(false);
	let tried = $state(false);
	let confirming = $state(false);
	let booking = $state(false);
	/* Sent, and not refused: never again from here, also while the page of the outcome opens. */
	let sent = $state(false);
	let failure = $state<string>();
	/* Affluences would not book without a token after all: the email has to be verified first. */
	let mustVerify = $state(false);
	let noteInput = $state<HTMLInputElement>();
	let phoneInput = $state<HTMLInputElement>();

	const noteError = $derived(
		tried && asksNote && seat.noteRequired && note.trim() === ''
			? m.library_note_required()
			: undefined
	);
	const phoneError = $derived(
		tried && phoneNeeded && phone.trim() === '' ? m.library_error_phone_required_title() : undefined
	);
	const consentError = $derived(
		tried && agreement && !accepted ? m.library_consent_required() : undefined
	);

	const facts = $derived.by((): Fact[] => [
		{
			label: m.library_fact_library(),
			value: library.place ? `${library.name} · ${library.place}` : library.name,
			icon: IconBooks
		},
		{
			label: m.library_fact_zone(),
			value: zone.name ?? m.library_zone_fallback(),
			icon: IconSquares
		},
		{
			label: m.library_fact_seat(),
			value: [seat.short, seat.outlet ? m.library_power_outlet() : seat.description]
				.filter(Boolean)
				.join(' · '),
			icon: IconArmchair
		},
		{ label: m.library_fact_when(), value: when, icon: IconClock },
		{ label: m.library_fact_book_as(), value: email || '—', icon: IconAt }
	]);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		tried = true;
		if (noteError) {
			noteInput?.focus();
			return;
		}
		if (phoneError) {
			phoneInput?.focus();
			return;
		}
		if (consentError) {
			await tick();
			document.getElementById(`${id}-consent`)?.focus();
			return;
		}
		if (!free || !email || !network.online || sent) return;
		confirming = true;
	}

	async function book() {
		const scope = session.current;
		if (!scope || booking || sent) return;
		failure = undefined;
		mustVerify = false;
		if (!network.online) {
			// Lost while the dialog was open: nothing was sent.
			failure = m.library_offline_write();
			return;
		}
		booking = true;
		/* The page may load the seats again meanwhile, and this step be gone with them. */
		const booked = onbooked;
		const already = onalready;
		const what: BookedSeat = {
			library: library.name,
			place: library.place,
			zone: zone.name ?? m.library_zone_fallback(),
			seat: seat.short,
			start: startDate,
			end: endDate,
			duration,
			email,
			linked: link.auth !== undefined
		};
		let outcome: BookingOutcome;
		try {
			outcome = await bookOnce(
				scope,
				link,
				{
					siteId,
					seatId: seat.id,
					day,
					start,
					duration,
					note: asksNote ? note.trim() || null : null,
					phone: phoneNeeded ? phone.trim() || null : null
				},
				what,
				told
			);
			sent = true;
		} catch (error) {
			if (session.current?.account.id !== scope.account.id) return;
			if (error instanceof SentAlreadyError) {
				already(error);
				return;
			}
			// Told in place, above the recap, once the dialog has closed; the free seats reload.
			failure = bookingFailure(error, email);
			mustVerify = !link.auth && toDataError(error).kind === 'auth';
			if (asksPhone(error)) {
				phoneAsked = true;
				tried = false;
				return;
			}
			onfailed();
			return;
		} finally {
			booking = false;
		}
		// Another account's page by now: this one's own pages tell of it.
		if (session.current?.account.id === scope.account.id) booked(outcome, what);
	}

	beforeNavigate((navigation) => {
		if (booking) navigation.cancel();
	});

	function guard(event: BeforeUnloadEvent) {
		if (booking) event.preventDefault();
	}
</script>

<svelte:window onbeforeunload={guard} />

<form class="confirm" novalidate onsubmit={submit}>
	{#if !free}
		<Banner
			tone="warning"
			title={m.library_seat_taken({
				seat: seat.short,
				time: formatTime(startDate)
			})}
			message={m.library_seat_taken_body()}
			role="alert"
		>
			{#snippet actions()}
				<Button size="sm" variant="solid" href={seatsHref}>{m.library_pick_another_seat()}</Button>
			{/snippet}
		</Banner>
	{:else if failure}
		<Banner
			tone="danger"
			title={phoneAsked && phone.trim() === ''
				? m.library_error_phone_required_title()
				: m.library_booking_failed()}
			message={mustVerify ? m.library_verify_to_book() : failure}
			role="alert"
		>
			{#snippet actions()}
				{#if mustVerify}
					<Button
						size="sm"
						variant="solid"
						href={loginHref(`${page.url.pathname}${page.url.search}` as ResolvedPathname)}
					>
						{m.library_verify()}
					</Button>
				{/if}
			{/snippet}
		</Banner>
	{/if}

	<Facts items={facts} label={m.library_step_confirm()} />

	{#if asksNote || phoneNeeded || agreement}
		<div class="fields">
			{#if asksNote}
				<TextField
					label={seat.noteLabel ?? m.library_note_fallback()}
					bind:value={note}
					bind:input={noteInput}
					optional={!seat.noteRequired}
					error={noteError}
					autocomplete="name"
					disabled={booking}
				/>
			{/if}
			{#if phoneNeeded}
				<TextField
					label={m.library_phone_label()}
					bind:value={phone}
					bind:input={phoneInput}
					type="tel"
					inputmode="tel"
					autocomplete="tel"
					placeholder={m.library_phone_placeholder()}
					error={phoneError}
					disabled={booking}
				/>
			{/if}
			{#if agreement}
				<div class="consent">
					<label class="consent-text" for="{id}-consent">
						{m.library_consent()}
						{#if terms}
							<a class="terms" href={terms} target="_blank" rel="external noopener noreferrer">
								{m.library_consent_name({ name: agreement.name ?? m.library_terms() })}
								<IconArrowSquareOut aria-hidden="true" />
							</a>
						{:else}
							{m.library_consent_name({ name: agreement.name ?? m.library_terms() })}
						{/if}
					</label>
					<Switch
						id="{id}-consent"
						bind:checked={accepted}
						disabled={booking}
						aria-invalid={consentError ? true : undefined}
						aria-describedby={consentError ? `${id}-consent-error` : undefined}
					/>
				</div>
				{#if consentError}
					<p class="error" id="{id}-consent-error" role="alert">{consentError}</p>
				{/if}
			{/if}
		</div>
	{/if}

	{#if !link.auth}
		<Banner tone="info" icon={IconEnvelope} message={m.library_confirm_verify_info({ email })} />
	{/if}

	{#if !network.online}
		<Banner tone="warning" message={m.library_offline_write()} />
	{/if}

	<div class="actions">
		<Button
			type="submit"
			variant="solid"
			size="lg"
			icon={IconArmchair}
			disabled={!network.online || !free || !email || sent}
		>
			{m.library_book_ellipsis()}
		</Button>
	</div>
</form>

<ConfirmDialog
	bind:open={confirming}
	title={m.library_book_confirm_title({ seat: seat.short })}
	message={link.auth
		? m.library_book_confirm_body({
				library: library.name,
				when: whenLong(startDate, endDate, true)
			})
		: m.library_confirm_verify_info({ email })}
	confirmLabel={m.library_book()}
	cancelLabel={m.ui_back()}
	onconfirm={book}
/>

<style>
	.confirm {
		display: grid;
		gap: var(--sp-5);
		max-inline-size: var(--w-reading);
	}

	.fields {
		display: grid;
		gap: var(--sp-4);
		padding: var(--sp-4) var(--sp-5) var(--sp-5);
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1), var(--inner-light);
	}

	.consent {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-4);
	}

	.consent-text {
		font: var(--type-ui);
		font-size: 0.9375rem;
		cursor: pointer;
		text-wrap: pretty;
	}

	.terms {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: var(--accent-text);
		font-weight: 600;
		text-decoration: none;
	}

	.terms :global(svg) {
		inline-size: 14px;
		block-size: 14px;
	}

	@media (hover: hover) {
		.terms:hover {
			text-decoration: underline;
		}
	}

	.error {
		margin-block-start: calc(-1 * var(--sp-2));
		color: var(--danger);
		font: var(--type-meta);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
	}
</style>
