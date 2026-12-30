<!-- Exam bookings that got no answer: no other goes out before the student has closed what is said of them. -->
<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { showWarning } from '#lib/ui/showWarning.ts';
	import { longWhen } from '../format.ts';
	import type { UnclearBookings } from '../live.svelte.ts';

	interface Props {
		unclear: UnclearBookings;
		/** Leads to the student's bookings, where they aren't on this page. */
		lead?: boolean;
	}

	let { unclear, lead = false }: Props = $props();

	let box = $state<HTMLElement>();

	export const show = () => showWarning(box);
</script>

{#if unclear.sent.length > 0}
	<div class="unclear" bind:this={box}>
		{#each unclear.sent as one (one.at)}
			{@const { title, date, timed } = one.what}
			<Banner
				tone="warning"
				title={[title || m.exams_call_unknown(), date && longWhen(date, timed)]
					.filter(Boolean)
					.join(' · ')}
				message={m.exams_unclear()}
				role="alert"
				ondismiss={() => unclear.close(one)}
				actions={lead ? bookings : undefined}
			/>
		{/each}
	</div>
{/if}

{#snippet bookings()}
	<Button size="sm" href={shellHref('services/exams')}>{m.exams_back_to_bookings()}</Button>
{/snippet}

<style>
	.unclear {
		display: grid;
		gap: var(--sp-3);
	}
</style>
