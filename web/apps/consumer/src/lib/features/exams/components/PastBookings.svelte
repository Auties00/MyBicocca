<script lang="ts">
	import IconCaretDown from '~icons/ph/caret-down';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import DateBadge from '#lib/ui/DateBadge.svelte';
	import Grade from '#lib/ui/Grade.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import { compact } from '#lib/ui/media.ts';
	import { kindLabel } from '../format.ts';
	import { bookingHref } from '../links.ts';
	import type { Booking } from '../model.ts';

	interface Props {
		bookings: readonly Booking[];
		/** Whether all are shown: the page keeps it, for its tabs and the paper make this list anew. */
		expanded?: boolean;
	}

	let { bookings, expanded = $bindable(false) }: Props = $props();

	/** The latest few; the rest on request, since a third-year history runs to dozens. */
	const FIRST = 5;

	const shown = $derived(expanded ? bookings : bookings.slice(0, FIRST));
</script>

<!-- From 600 px a booking opens over the list, which stays where it is. -->
<div class="past" data-sveltekit-reset={compact.current ? undefined : 'false'}>
	<ListGroup label={m.exams_past_heading()} lazy={expanded && bookings.length > 50}>
		{#each shown as booking (booking.slug)}
			{#snippet grade()}<Grade grade={booking.grade} />{/snippet}
			{@const graded = booking.published && booking.grade.kind !== 'unknown'}
			<ListRow
				title={booking.title || m.exams_kind_unknown()}
				description={[
					kindLabel(booking.kind, booking.callType),
					booking.at?.getFullYear(),
					graded ? null : m.exams_awaiting_result()
				]
					.filter(Boolean)
					.map(String)}
				href={bookingHref(booking.slug)}
				trailing={graded ? grade : undefined}
				chevron
			>
				{#snippet leading()}
					{#if booking.at}<DateBadge date={booking.at} size="sm" tone="neutral" />{/if}
				{/snippet}
			</ListRow>
		{/each}
	</ListGroup>
	{#if bookings.length > FIRST}
		<div class="more">
			<Button
				variant="ghost"
				size="sm"
				trailingIcon={IconCaretDown}
				aria-expanded={expanded}
				onclick={() => (expanded = !expanded)}
			>
				{expanded ? m.exams_show_fewer() : m.exams_show_all_past({ count: bookings.length })}
			</Button>
		</div>
	{/if}
</div>

<style>
	.past {
		display: grid;
		gap: var(--sp-4);
	}

	.more {
		display: flex;
		justify-content: center;
	}

	.more :global([aria-expanded='true'] svg:last-child) {
		transform: rotate(180deg);
	}

	.more :global(svg:last-child) {
		transition: transform var(--dur-base) var(--ease-out);
	}
</style>
