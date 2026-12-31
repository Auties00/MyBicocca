<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { LineLayer } from '@mybicocca/lab-server/protocol';
	import IconBack from '~icons/material-symbols/arrow-back';
	import IconTrash from '~icons/material-symbols/delete-outline';
	import Button from '#lib/ui/Button.svelte';
	import { demoLab } from './demo.ts';
	import { KIND_NAMES, LINE_LAYERS } from './editor.svelte.ts';
	import { countOf, deletion } from './items.ts';
	import type { Lab } from './lab.ts';
	import Self from './Selected.svelte';

	let { lab }: { lab: Lab } = $props();

	const { venue, editor, readonly } = $derived(lab);
	const lines = $derived(
		[...editor.selection].filter((k) => k.startsWith('line ')).map((k) => k.slice('line '.length))
	);

	function remove() {
		venue.edit(deletion(venue, editor.selection));
		editor.select();
	}

	const become = (layer: LineLayer) =>
		venue.edit(lines.map((id) => ({ op: 'set', kind: 'line', id, fields: { layer } })));
</script>

<div class="selected">
	<header>
		<Button
			variant="quiet"
			icon={IconBack}
			label="Back to the list"
			keys="Esc"
			onclick={() => editor.select()}
		/>
		<h2>{countOf(editor.selection, KIND_NAMES)}</h2>
	</header>
	{#if !readonly}
		<p>
			Drag any of them, or use the arrow keys, to move them all: 1 cm a press, 10 cm with Shift.
		</p>
		{#if lines.length > 0}
			<div class="row" role="group" aria-label="Change the lines to">
				<span>Change the lines to</span>
				{#each Object.entries(LINE_LAYERS) as [layer, name] (layer)}
					<Button onclick={() => become(layer as LineLayer)}>{name}</Button>
				{/each}
			</div>
		{/if}
		<Button variant="danger" icon={IconTrash} onclick={remove}>Delete them</Button>
	{/if}
</div>

{#snippet preview()}
	<div style="inline-size: 320px">
		<Self lab={demoLab(['beacon b1', 'line hall-1', 'line hall2-1'])} />
	</div>
{/snippet}

<style>
	.selected {
		display: grid;
		justify-items: start;
		gap: 12px;
		padding: 10px 18px;
	}

	header {
		display: flex;
		align-items: center;
		gap: 4px;
		margin-inline-start: -6px;
	}

	h2 {
		padding-inline-start: 4px;
		font: var(--type-title-m);
	}

	p,
	span {
		inline-size: 100%;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
</style>
