<script lang="ts">
	import type { Career } from '#lib/data/account.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { careerGroups } from '../careerLabels.ts';
	import CareerOption from './CareerOption.svelte';

	interface Props {
		careers: readonly Career[];
		selected: number | null | undefined;
		/** The question the careers answer, for screen readers: the step's own title. */
		label: string;
		disabled?: boolean;
		onselect: (id: number) => void;
	}

	let { careers, selected, label, disabled = false, onselect }: Props = $props();

	const id = $props.id();
	const groups = $derived(careerGroups(careers));
</script>

{#snippet options(list: readonly Career[])}
	<div class="options">
		{#each list as career (career.id)}
			<CareerOption
				{career}
				name="{id}-career"
				checked={selected === career.id}
				onselect={() => onselect(career.id)}
			/>
		{/each}
	</div>
{/snippet}

<!-- One radio group across both lists, so the arrow keys walk from the open careers to the ended. -->
<fieldset class="careers" {disabled}>
	<legend class="sr-only">{label}</legend>
	{#if groups.open.length > 0}
		{@render options(groups.open)}
	{/if}
	{#if groups.ended.length > 0}
		<p class="group">{m.auth_career_ended_group()}</p>
		{@render options(groups.ended)}
	{/if}
</fieldset>

<style>
	.careers {
		display: grid;
		gap: 8px;
		inline-size: 100%;
		min-inline-size: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}

	.options {
		display: grid;
		gap: 8px;
	}

	.group {
		margin: 12px 0 0;
		color: var(--text-muted);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	legend + .group {
		margin-block-start: 0;
	}
</style>
