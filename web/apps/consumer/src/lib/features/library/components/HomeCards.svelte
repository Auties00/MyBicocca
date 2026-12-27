<script lang="ts">
	import IconArrowRight from '~icons/ph/arrow-right';
	import IconBooks from '~icons/ph/books';
	import { m } from '#lib/paraglide/messages.js';
	import Card from '#lib/ui/Card.svelte';
	import IconChip from '#lib/ui/IconChip.svelte';
	import { librariesHref } from '../links.ts';
	import type { Reservation } from '../model.ts';
	import NextBooking from './NextBooking.svelte';

	interface Props {
		/** The libraries the student is likeliest to use, by name; undefined while they load. */
		names: readonly string[] | undefined;
		/** The booking to come next; without one the libraries take the whole width. */
		next: Reservation | undefined;
		/** The bookings are loading and there was one last time: its place is held. */
		awaited?: boolean;
		now: number;
	}

	let { names, next, awaited = false, now }: Props = $props();

	const beside = $derived(next !== undefined || awaited);
</script>

<!-- Side by side while each keeps a readable width, else one under the other: no booking moves the rest. -->
<div class={['cards', { beside }]}>
	<Card href={librariesHref()}>
		<div class="card">
			<IconChip icon={IconBooks} tone="accent" />
			<div class="text">
				<h2 class="title">{m.library_libraries_heading()}</h2>
				{#if beside && names && names.length > 0}
					{#each names as name, index (index)}<p class="line">{name}</p>{/each}
				{:else}
					<p class="line">{m.library_home_libraries_body()}</p>
				{/if}
				{#if !beside}
					<span class="more">
						{m.library_home_see_libraries()}<IconArrowRight aria-hidden="true" />
					</span>
				{/if}
			</div>
		</div>
	</Card>

	{#if beside}<NextBooking reservation={next} {now} />{/if}
</div>

<style>
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr));
		gap: var(--sp-3);
		/* Tall enough for a booking, so the rows below stay put when one arrives. */
		min-block-size: 11.75rem;
	}

	/* The seat takes a second line. */
	@container page (width < 19rem) {
		.cards {
			min-block-size: 12.5rem;
		}
	}

	/* One under the other (large text): each icon beside its text, so both take the height held. */
	@container page (width < calc(17rem + 12px)) {
		.beside {
			--card-direction: row;
			--card-text: 1;
		}
	}

	.card {
		display: flex;
		flex: 1;
		flex-direction: var(--card-direction, column);
		justify-content: space-between;
		gap: var(--sp-3);
	}

	.text {
		display: grid;
		/* No wider than the card, or a long name runs out of it. */
		grid-template-columns: minmax(0, 1fr);
		flex-grow: var(--card-text, 0);
		gap: 2px;
		min-inline-size: 0;
	}

	.title {
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
		overflow-wrap: break-word;
	}

	.line {
		color: var(--text-muted);
		font: var(--type-meta);
		overflow-wrap: break-word;
	}

	.more {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin-block-start: var(--sp-2);
		color: var(--accent-text);
		font: var(--type-ui-strong);
	}

	.more :global(svg) {
		inline-size: 16px;
		block-size: 16px;
	}
</style>
