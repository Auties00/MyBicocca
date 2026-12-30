<script lang="ts">
	import IconEnvelope from '~icons/ph/envelope-simple';
	import IconLink from '~icons/ph/link';
	import IconWarning from '~icons/ph/warning';
	import { goto } from '$app/navigation';
	import { network } from '#lib/data/network.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Outcome from '#lib/ui/Outcome.svelte';
	import { durationLabel, whenLong } from '../format.ts';
	import { bookingsHref, homeHref, loginHref } from '../links.ts';
	import { keepSentLink } from '../sentLink.ts';
	import { linkFailure, requestLink, type BookingOutcome } from '../writes.ts';
	import type { BookedSeat } from '../bookings.ts';
	import Pieces from '#lib/ui/Pieces.svelte';

	interface Props {
		booked: BookedSeat;
		outcome: Exclude<BookingOutcome, { state: 'booked' }>;
		/** The student read this, and books all the same. */
		onanyway?: () => void;
	}

	let { booked, outcome, onanyway }: Props = $props();

	/* Where Affluences sent the link that confirms the seat. */
	const email = $derived(outcome.email);
	/* Affluences did not say whether it kept the seat. */
	const unclear = $derived(outcome.state === 'unclear');
	/* The bookings are there to look at: nothing to link. */
	const linked = $derived(outcome.linked);

	let sending = $state(false);
	let failure = $state<{ title: string; body: string }>();

	/** Emails the link to the student's bookings, then waits for it on the page of the email check. */
	async function link() {
		const scope = session.current;
		if (!scope || sending) return;
		sending = true;
		failure = undefined;
		try {
			const uuid = await requestLink(scope, email);
			// The page of the email check looks it up by the account's address: capitals don't matter.
			const own = scope.account.username;
			const address = own.toLowerCase() === email.toLowerCase() ? own : email;
			keepSentLink(scope.account.id, { uuid, email: address, sentAt: Date.now() });
			await goto(loginHref(bookingsHref()));
		} catch (error) {
			failure = linkFailure(error, email, true);
		} finally {
			sending = false;
		}
	}
</script>

<Outcome
	icon={unclear && linked ? IconWarning : IconEnvelope}
	tone={unclear ? 'warning' : 'info'}
	title={unclear ? m.library_booking_unclear_title() : m.library_booking_confirm_email_title()}
>
	<p class="what"><Pieces parts={[booked.library, booked.zone, booked.seat]} /></p>
	<p class="when">
		<Pieces parts={[whenLong(booked.start, booked.end), durationLabel(booked.duration)]} />
	</p>
	<p class="body">
		{!unclear
			? m.library_booking_confirm_email_body({ email })
			: linked
				? m.library_booking_unclear_linked_body()
				: m.library_booking_unclear_body({ email })}
	</p>
	{#if !linked}<p class="body">{m.library_booking_link_after_confirm_body()}</p>{/if}
	{#if failure}
		<Banner tone="danger" title={failure.title} message={failure.body} role="alert" />
	{/if}
	{#snippet actions()}
		{#if linked}
			<Button variant="solid" href={bookingsHref()}>{m.library_go_to_bookings()}</Button>
		{:else}
			<Button
				variant="solid"
				icon={IconLink}
				loading={sending}
				disabled={!network.online}
				onclick={link}
			>
				{m.library_link_my_bookings()}
			</Button>
		{/if}
		{#if onanyway}
			<Button variant="ghost" onclick={onanyway}>{m.library_book_anyway()}</Button>
		{:else}
			<Button variant="ghost" href={homeHref()}>{m.library_done()}</Button>
		{/if}
	{/snippet}
</Outcome>

<style>
	.when {
		color: var(--text-muted);
		font: var(--type-ui);
		font-variant-numeric: tabular-nums;
	}

	.body {
		max-inline-size: 52ch;
		color: var(--text-muted);
		overflow-wrap: anywhere;
		text-wrap: pretty;
	}
</style>
