<script lang="ts">
	import IconCheckBold from '~icons/ph/check-bold';
	import { formatNumber } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Icon } from '#lib/ui/types.ts';

	interface Props {
		number: number | null;
		/** In place of a number, where there is none. */
		icon?: Icon;
		/** All of it is done: the tick a finished file has too. */
		done: boolean;
	}

	let { number, icon: Glyph, done }: Props = $props();
</script>

<!-- A section's number in a small tonal chip, as the app's icon chips are. -->
<span class={['mark', { done }]}>
	{#if done}
		<IconCheckBold aria-hidden="true" />
		<span class="sr-only">{m.course_section_completed()}</span>
	{:else if number !== null}
		<span aria-hidden="true">{formatNumber(number)}</span>
	{:else if Glyph}
		<Glyph aria-hidden="true" />
	{/if}
</span>

<style>
	.mark {
		display: grid;
		place-items: center;
		inline-size: 32px;
		block-size: 32px;
		border-radius: var(--r-sm);
		background: var(--course-container);
		color: var(--course-ink);
		font: var(--type-ui-strong);
		font-variant-numeric: lining-nums tabular-nums;
		transition:
			background-color var(--dur-base) var(--ease-out),
			color var(--dur-base) var(--ease-out);
	}

	.mark :global(svg) {
		inline-size: var(--icon-sm);
		block-size: var(--icon-sm);
	}

	.done {
		background: var(--course-bar);
		color: var(--surface);
	}

	/* The number's line is no taller than its square. */
	:global(html[data-large-text]) .mark {
		font-size: min(0.875rem, 24px);
		line-height: 1;
	}

	@media (prefers-reduced-motion: reduce) {
		.mark {
			transition: none;
		}
	}
</style>
