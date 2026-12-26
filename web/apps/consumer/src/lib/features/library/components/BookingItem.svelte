<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import BookingCard from '#lib/ui/BookingCard.svelte';
	import { whenShort } from '../format.ts';
	import { reservationHref } from '../links.ts';
	import { isOngoing, isOver, type Reservation } from '../model.ts';

	interface Props {
		reservation: Reservation;
		now: number;
	}

	let { reservation, now }: Props = $props();

	const past = $derived(isOver(reservation, now));
	const ongoing = $derived(isOngoing(reservation, now));
</script>

<BookingCard
	href={reservationHref(reservation.id)}
	date={reservation.start}
	title={reservation.library || m.library_reservation()}
	{past}
	status={ongoing
		? { label: m.library_ongoing(), tone: 'accent' }
		: !past && reservation.state === 'awaiting'
			? { label: m.library_awaiting() }
			: undefined}
	when={whenShort(reservation, now)}
	place={reservation.place ? { label: reservation.place } : undefined}
>
	{#snippet subtitle()}
		<span translate="no">{reservation.seatShort}</span>
		{#if reservation.outlet}· {m.library_power_outlet()}{/if}
	{/snippet}
</BookingCard>
