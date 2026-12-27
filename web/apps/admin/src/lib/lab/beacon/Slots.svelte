<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Item } from '@mybicocca/lab-server/protocol';
	import { SLOTS, slotsOf, unheard } from './battery.ts';
	import Self from './Slots.svelte';

	/** What a beacon broadcasts. A slot that is set but was never heard is grey. */
	let { fields }: { fields: Item<'beacon'>['fields'] } = $props();

	const SHORT = { UID: 'UID', TLM: 'TLM', IBEACON: 'iB', URL: 'URL' };
	const slots = $derived(slotsOf(fields));
</script>

{#if slots.length > 0}
	<span class="slots">
		{#each slots as slot (slot)}
			{@const silent = unheard(fields, slot)}
			<span class={['slot', slot, { silent }]}>
				<span aria-hidden="true">{SHORT[slot]}</span>
				<span class="sr-only">{SLOTS[slot]}{silent ? ', never heard' : ''}</span>
			</span>
		{/each}
	</span>
{/if}

{#snippet preview()}
	{@const some = [
		{ slots: ['UID', 'TLM', 'IBEACON', 'URL'] },
		{ slots: ['UID', 'TLM'], frames: ['ed_uid'] }
	]}
	{#each ['light', 'dark'] as theme (theme)}
		<div style="display: flex; gap: 24px; color-scheme: {theme}; background: var(--surface)">
			{#each some as one, i (i)}
				<Self fields={{ label: 'B1', building: 'Demo', status: 'mounted', ...one }} />
			{/each}
		</div>
	{/each}
{/snippet}

<style>
	.slots {
		display: flex;
		flex-wrap: wrap;
		gap: 3px;
	}

	.slot {
		position: relative;
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 0 6px;
		border-radius: 999px;
		font: 700 0.625rem / 1.71 var(--font-ui);
		white-space: nowrap;
	}

	.slot::before {
		inline-size: 5px;
		block-size: 5px;
		border-radius: 50%;
		background: var(--dot);
		content: '';
	}

	.UID {
		--dot: var(--uid);
		background: var(--uid-container);
		color: var(--on-uid);
	}

	.TLM {
		--dot: var(--tlm);
		background: var(--tlm-container);
		color: var(--on-tlm);
	}

	.IBEACON {
		--dot: var(--ibeacon);
		background: var(--ibeacon-container);
		color: var(--on-ibeacon);
	}

	.URL {
		--dot: var(--url);
		background: var(--url-container);
		color: var(--on-url);
	}

	.silent {
		--dot: var(--silent);
		background: var(--silent-container);
		color: var(--on-silent);
	}
</style>
