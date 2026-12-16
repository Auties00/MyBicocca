<script lang="ts">
	import IconCheckCircle from '~icons/ph/check-circle';
	import IconHourglass from '~icons/ph/hourglass-medium';
	import { formatDate } from '#lib/format/dates.ts';
	import { formatCurrency } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import DataTable, { type DataColumn } from '#lib/ui/DataTable.svelte';
	import Sections from '#lib/ui/Sections.svelte';
	import StatusChip from '#lib/ui/StatusChip.svelte';
	import { reasonName, refundHref, yearLabel } from '../format.ts';
	import type { Refund } from '../refunds.ts';
	import type { Refunds } from '../stores.svelte.ts';

	interface Props {
		refunds: Refunds;
		selected?: string;
	}

	let { refunds, selected }: Props = $props();

	const list = $derived(refunds.list ?? []);
	const processingTotal = $derived(
		refunds.processing.reduce((sum, refund) => sum + (refund.amount ?? 0), 0)
	);
	const refunded = $derived(list.filter((refund) => refund.refunded));
	const total = (amount: number) =>
		amount > 0 ? m.payments_refunds_section_total({ amount: formatCurrency(amount) }) : undefined;

	const status = (refund: Refund) =>
		refund.refunded ? m.payments_refund_refunded() : m.payments_refund_processing();
	const line = (refund: Refund) =>
		[
			status(refund),
			refund.academicYear === null
				? null
				: m.payments_year_short({ year: yearLabel(refund.academicYear) })
		]
			.filter(Boolean)
			.join(' · ');
	const money = (refund: Refund) => (refund.amount === null ? '—' : formatCurrency(refund.amount));

	const columns: DataColumn<Refund>[] = [
		{
			id: 'what',
			label: m.payments_col_description(),
			value: (refund) => refund.description ?? m.payments_refund_fallback(),
			sub: (refund) =>
				refund.creditedOn
					? m.payments_refund_credited_on({
							date: formatDate(refund.creditedOn, 'medium'),
							day: refund.creditedOn.getDate()
						})
					: undefined,
			wrap: true
		},
		{
			id: 'year',
			label: m.payments_col_year(),
			value: (refund) => yearLabel(refund.academicYear),
			narrow: 'hide'
		},
		{
			id: 'reason',
			label: m.payments_refund_reason(),
			value: (refund) =>
				refund.reasonCode ? (reasonName(refund.reasonCode) ?? refund.reasonCode) : '—',
			cell: reason,
			wrap: true,
			narrow: 'hide'
		},
		{
			id: 'status',
			label: m.payments_col_status(),
			value: status,
			cell: state,
			narrow: 'hide'
		},
		{
			id: 'amount',
			label: m.payments_col_amount(),
			value: money,
			cell: amount,
			align: 'end',
			narrow: 'meta'
		}
	];
</script>

<Sections
	label={m.shell_service_refunds()}
	sections={[
		{
			id: 'processing',
			title: m.payments_refund_processing(),
			caption: total(processingTotal),
			count: refunds.processing.length,
			content: processing
		},
		{
			id: 'refunded',
			title: m.payments_refund_refunded(),
			caption: total(refunds.total),
			count: refunded.length,
			content: done
		}
	].filter((section) => section.count > 0)}
/>

{#snippet processing()}
	{@render table(refunds.processing, m.payments_refund_processing())}
{/snippet}

{#snippet done()}
	{@render table(refunded, m.payments_refund_refunded())}
{/snippet}

{#snippet table(rows: readonly Refund[], label: string)}
	<DataTable
		{label}
		{rows}
		{columns}
		key={(refund) => refund.key}
		href={(refund) => refundHref(refund.key)}
		selected={(refund) => refund.key === selected}
		icon={(refund) => ({
			icon: refund.refunded ? IconCheckCircle : IconHourglass,
			tone: refund.refunded ? 'success' : 'neutral'
		})}
		description={line}
	/>
{/snippet}

{#snippet reason(refund: Refund)}
	{#if refund.reasonCode}
		{@const name = reasonName(refund.reasonCode)}
		{#if name}
			{name}
			<span class="sub code" translate="no">{refund.reasonCode}</span>
		{:else}
			<span class="code" translate="no">{refund.reasonCode}</span>
		{/if}
	{:else}
		—
	{/if}
{/snippet}

{#snippet state(refund: Refund)}
	<StatusChip size="sm" status={refund.refunded ? 'success' : 'pending'} label={status(refund)} />
{/snippet}

{#snippet amount(refund: Refund)}
	<span class="amount">{money(refund)}</span>
{/snippet}

<style>
	.amount {
		font-weight: 600;
	}

	.code {
		color: var(--text-muted);
		font-variant-numeric: tabular-nums slashed-zero;
	}

	.sub {
		display: block;
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
