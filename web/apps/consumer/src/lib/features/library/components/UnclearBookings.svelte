<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type { Sent } from '#lib/data/sendOnce.ts';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import type { BookedSeat } from '../bookings.ts';
	import { whenLong } from '../format.ts';
	import { bookingsHref } from '../links.ts';
	import Pieces from '#lib/ui/Pieces.svelte';

	interface Props {
		/** Bookings that got no answer. */
		sent: readonly Sent<BookedSeat>[];
		/** Leads to the student's bookings, where they aren't on this page. */
		lead?: boolean;
	}

	let { sent, lead = false }: Props = $props();
</script>

{#each sent as { what, at } (at)}
	<Banner tone="warning" title={m.library_booking_unclear_title()} role="status">
		<p><Pieces parts={[what.library, what.seat, whenLong(what.start, what.end)]} /></p>
		<p>
			{what.linked
				? m.library_booking_unclear_linked_body()
				: m.library_booking_unclear_body({ email: what.email })}
		</p>
		{#snippet actions()}
			{#if lead && what.linked}
				<Button size="sm" href={bookingsHref()}>{m.library_my_bookings()}</Button>
			{/if}
		{/snippet}
	</Banner>
{/each}
