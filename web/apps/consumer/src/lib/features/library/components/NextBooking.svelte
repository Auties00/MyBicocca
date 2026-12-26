<script lang="ts">
	import IconArmchair from '~icons/ph/armchair';
	import { m } from '#lib/paraglide/messages.js';
	import Card from '#lib/ui/Card.svelte';
	import IconChip from '#lib/ui/IconChip.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { bookingDay, bookingTime, seatAndLibrary } from '../format.ts';
	import { reservationHref } from '../links.ts';
	import type { Reservation } from '../model.ts';

	interface Props {
		/** Undefined while the bookings load: its place is held. */
		reservation: Reservation | undefined;
		now: number;
	}

	let { reservation, now }: Props = $props();
</script>

{#if reservation}
	<Card href={reservationHref(reservation.id)} tone="container">
		<div class="booking">
			<IconChip icon={IconArmchair} tone="accent" />
			<div class="text">
				<h2 class="label">{m.library_home_your_booking()}</h2>
				<p class="title">{bookingDay(reservation.start, now)}</p>
				<p class="line time">{bookingTime(reservation)}</p>
				<p class="line">{seatAndLibrary(reservation)}</p>
			</div>
		</div>
	</Card>
{:else}
	<Card tone="container">
		<div class="booking" aria-hidden="true">
			<Skeleton width="40px" height="40px" radius="12px" />
			<div class="text">
				<span class="label"><Skeleton variant="text" width="80%" /></span>
				<span class="title"><Skeleton variant="text" width="55%" /></span>
				<span class="line"><Skeleton variant="text" width="65%" /></span>
				<span class="line"><Skeleton variant="text" width="85%" /></span>
			</div>
		</div>
	</Card>
{/if}

<style>
	.booking {
		display: flex;
		flex: 1;
		flex-direction: var(--card-direction, column);
		justify-content: space-between;
		gap: var(--sp-3);
	}

	/* The chip's own pink is the card's. */
	.booking :global(.chip) {
		--chip-bg: var(--surface);
	}

	.text {
		display: grid;
		flex-grow: var(--card-text, 0);
		gap: 2px;
		min-inline-size: 0;
	}

	.title {
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
		overflow-wrap: break-word;
	}

	.label {
		font: var(--type-label);
		opacity: 0.85;
	}

	.line {
		font: var(--type-meta);
		opacity: 0.88;
		overflow-wrap: break-word;
	}

	.time {
		font-variant-numeric: tabular-nums;
	}
</style>
