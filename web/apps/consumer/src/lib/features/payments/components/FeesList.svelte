<script lang="ts">
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import IconChecks from '~icons/ph/checks';
	import { today } from '#lib/data/clock.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Sections from '#lib/ui/Sections.svelte';
	import type { Fees } from '../stores.svelte.ts';
	import InvoiceHistory from './InvoiceHistory.svelte';
	import InvoiceTicket from './InvoiceTicket.svelte';

	interface Props {
		fees: Fees;
		/** An invoice is open beside the list, which is then a narrow column. */
		beside: boolean;
		selected?: string;
	}

	let { fees, beside, selected }: Props = $props();

	const toPay = $derived(fees.split.toPay);
	const settled = $derived(fees.years.reduce((sum, year) => sum + year.invoices.length, 0));
</script>

<Sections
	label={m.shell_service_fees()}
	sections={[
		{
			id: 'to-pay',
			title: m.payments_to_pay_heading(),
			caption: toPay.length > 0 && !beside ? m.payments_to_pay_description() : undefined,
			count: toPay.length,
			content: due
		},
		...(fees.years.length > 0
			? [
					{
						id: 'history',
						title: m.payments_history_heading(),
						caption: beside ? undefined : m.payments_history_description(),
						count: settled,
						content: history
					}
				]
			: [])
	]}
/>

{#snippet due()}
	{#if toPay.length > 0}
		<ul class={['tickets', { beside }]} role="list">
			{#each toPay as invoice (invoice.id)}
				<li>
					<InvoiceTicket
						{invoice}
						today={today.current}
						selected={String(invoice.id) === selected}
					/>
				</li>
			{/each}
		</ul>
	{:else}
		<!-- The same empty state as every list's, in the tone of a good outcome. -->
		<EmptyState
			icon={IconChecks}
			tone="success"
			title={m.payments_nothing_due_title()}
			body={m.payments_nothing_due_body()}
		/>
	{/if}
{/snippet}

{#snippet history()}
	<InvoiceHistory years={fees.years} {selected} label={m.payments_history_heading()} />
{/snippet}

<style>
	.tickets {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
		gap: var(--sp-4);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.tickets.beside {
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-3);
	}
</style>
