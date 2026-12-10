<script lang="ts">
	import type { Career } from '#lib/data/account.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { careerGroups } from '../careerLabels.ts';
	import CareerOption from './CareerOption.svelte';

	interface Props {
		careers: readonly Career[];
		/** Whether a career is ticked. */
		picked: (id: number) => boolean;
		/** The question the careers answer, for screen readers: the step's own title. */
		label: string;
		disabled?: boolean;
		onpick: (id: number, picked: boolean) => void;
	}

	let { careers, picked, label, disabled = false, onpick }: Props = $props();

	const groups = $derived(careerGroups(careers));
</script>

{#snippet options(list: readonly Career[])}
	<div class="options">
		{#each list as career (career.id)}
			<CareerOption
				{career}
				checked={picked(career.id)}
				onchange={(checked) => onpick(career.id, checked)}
			/>
		{/each}
	</div>
{/snippet}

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
