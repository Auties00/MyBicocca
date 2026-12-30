<script lang="ts">
	import IconPiggyBank from '~icons/ph/piggy-bank';
	import { formatCurrency } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import DataTable, { type DataColumn } from '#lib/ui/DataTable.svelte';
	import { iseeHref, yearLabel } from '../format.ts';
	import type { IseeYear } from '../isee.ts';
	import type { Isee } from '../stores.svelte.ts';
	import DeclareCard from './DeclareCard.svelte';

	interface Props {
		isee: Isee;
		beside: boolean;
		selected?: string;
	}

	let { isee, beside, selected }: Props = $props();

	const years = $derived(isee.list ?? []);
	const open = (year: IseeYear) => String(year.year) === selected;

	const columns: DataColumn<IseeYear>[] = [
		{
			id: 'year',
			label: m.payments_col_year(),
			value: (year) => m.payments_academic_year({ year: yearLabel(year.year) })
		},
		{
			id: 'isee',
			label: m.payments_isee_indicator(),
			value: (year) => formatCurrency(year.isee),
			cell: indicator,
			align: 'end',
			narrow: 'meta'
		},
		{
			id: 'threshold',
			label: m.payments_isee_threshold(),
			value: (year) => (year.threshold === null ? '—' : formatCurrency(year.threshold)),
			align: 'end',
			narrow: 'hide'
		},
		{
			id: 'exemption',
			label: m.payments_isee_exemption(),
			value: (year) => year.exemption ?? '—',
			// Esse3's own words, in Italian whatever the UI's language.
			lang: (year) => (year.exemption === null ? undefined : 'it'),
			wrap: true
		}
	];
</script>

{#snippet indicator(year: IseeYear)}
	<span class="strong">{formatCurrency(year.isee)}</span>
{/snippet}

<div class="isee">
	{#if isee.declarable !== null}
		<DeclareCard year={isee.declarable} compact={beside} />
	{/if}

	{#if years.length > 0}
		<DataTable
			label={m.payments_isee_list_label()}
			rows={years}
			{columns}
			key={(year) => year.year}
			href={(year) => iseeHref(year.year)}
			selected={open}
			icon={() => ({ icon: IconPiggyBank, tone: 'accent' })}
			description={(year) => year.exemption ?? year.course ?? undefined}
			descriptionLang={(year) => ((year.exemption ?? year.course) === null ? undefined : 'it')}
		/>
	{/if}
</div>

<style>
	.isee {
		display: grid;
		gap: var(--sp-5);
	}

	.strong {
		font-weight: 600;
	}
</style>
