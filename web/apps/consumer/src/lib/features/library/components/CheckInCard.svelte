<script lang="ts">
	import IconCheckCircle from '~icons/ph/check-circle';
	import IconQrCode from '~icons/ph/qr-code';
	import { m } from '#lib/paraglide/messages.js';
	import Badge from '#lib/ui/Badge.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Card from '#lib/ui/Card.svelte';
	import { bookingDay, bookingTime, seatAndLibrary } from '../format.ts';
	import { reservationHref } from '../links.ts';
	import type { Reservation } from '../model.ts';

	interface Props {
		reservation: Reservation;
		now: number;
		/** Checked in on this page, before the bookings reload with it. */
		checkedInHere?: boolean;
		oncheckin: () => void;
	}

	let { reservation, now, checkedInHere = false, oncheckin }: Props = $props();

	const checkedIn = $derived(checkedInHere || reservation.checkedIn);
	let news = $state<HTMLElement>();

	/** The button is gone once checked in: the focus goes to the news. */
	export function focusNews() {
		news?.focus();
	}
</script>

<!-- A booking the library takes a check-in for: its link and the check-in, side by side where wide. -->
<Card tone="container" padding="none">
	<div class="live">
		<a class="booking" href={reservationHref(reservation.id)}>
			<span class="states">
				<span class="state">
					{reservation.startsAt <= now ? m.library_ongoing() : m.library_starting_soon()}
				</span>
				{#if reservation.state === 'awaiting'}<Badge>{m.library_awaiting()}</Badge>{/if}
			</span>
			<span class="day">{bookingDay(reservation.start, now)}</span>
			<span class="time">{bookingTime(reservation)}</span>
			<span>{seatAndLibrary(reservation)}</span>
		</a>
		<div class="check-in">
			<p class={{ 'sr-only': !checkedIn }} role="status" tabindex="-1" bind:this={news}>
				{#if checkedIn}<IconCheckCircle aria-hidden="true" />{m.library_checked_in()}{/if}
			</p>
			{#if !checkedIn}
				<Button variant="solid" icon={IconQrCode} onclick={oncheckin}>
					{m.library_check_in()}
				</Button>
			{:else if !checkedInHere}
				<!-- `validated` is read as attendance, unproven so far: checking in again stays possible. -->
				<Button variant="ghost" icon={IconQrCode} onclick={oncheckin}>
					{m.library_check_in_again()}
				</Button>
			{/if}
		</div>
	</div>
</Card>

<style>
	.live {
		display: flex;
		flex: 1;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
	}

	.booking {
		display: grid;
		flex: 1 1 14rem;
		gap: 2px;
		padding: 16px;
		border-radius: var(--r-lg);
		color: inherit;
		font: var(--type-ui);
		text-decoration: none;
	}

	@media (hover: hover) {
		.booking:hover {
			background: var(--state-hover);
		}
	}

	.states {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
	}

	.state {
		font: var(--type-ui-strong);
	}

	.day {
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
	}

	.time {
		font-variant-numeric: tabular-nums;
	}

	.check-in {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 12px;
		padding: 0 16px 16px;
	}

	.check-in p:not(:global(.sr-only)) {
		display: flex;
		align-items: center;
		gap: 6px;
		font: var(--type-ui-strong);
	}

	.check-in p :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}
</style>
