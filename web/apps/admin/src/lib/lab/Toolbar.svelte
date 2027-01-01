<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { AreaUse, LineLayer } from '@mybicocca/lab-server/protocol';
	import type { Component } from 'svelte';
	import type { SvelteHTMLElements } from 'svelte/elements';
	import IconRedo from '~icons/material-symbols/redo';
	import IconUndo from '~icons/material-symbols/undo';
	import IconBeacon from '~icons/material-symbols/sensors';
	import IconCursor from '~icons/material-symbols/arrow-selector-tool-outline';
	import IconCheckpoint from '~icons/material-symbols/flag-outline';
	import IconLine from '~icons/material-symbols/polyline-outline';
	import IconArea from '~icons/material-symbols/activity-zone-outline';
	import IconRoom from '~icons/material-symbols/label-outline';
	import Button from '#lib/ui/Button.svelte';
	import { demoLab } from './demo.ts';
	import { AREA_USES, LINE_LAYERS, type Tool } from './editor.svelte.ts';
	import type { Lab } from './lab.ts';
	import Self from './Toolbar.svelte';

	let { lab }: { lab: Lab } = $props();

	const { editor, venue } = $derived(lab);

	const TOOLS: [Tool, string, string, Component<SvelteHTMLElements['svg']>][] = [
		['select', 'Select and move', 'V', IconCursor],
		['beacon', 'Add a beacon', 'B', IconBeacon],
		['checkpoint', 'Add a checkpoint', 'C', IconCheckpoint],
		['room', 'Add a room name', 'R', IconRoom],
		['line', 'Draw walls, doors and stairs', 'W', IconLine],
		['area', 'Correct walkable areas', 'A', IconArea]
	];
</script>

<div class="toolbar">
	<div class="bar" role="toolbar" aria-label="Tools" aria-orientation="vertical">
		{#each TOOLS as [tool, label, keys, icon] (tool)}
			<Button
				variant="quiet"
				{icon}
				{label}
				{keys}
				tipSide="right"
				pressed={editor.tool === tool}
				onclick={() => editor.pick(tool)}
			/>
		{/each}
		<hr />
		<Button
			variant="quiet"
			icon={IconUndo}
			label="Undo"
			keys="Ctrl+Z"
			tipSide="right"
			disabled={!venue.canUndo}
			onclick={() => venue.undo()}
		/>
		<Button
			variant="quiet"
			icon={IconRedo}
			label="Redo"
			keys="Ctrl+Shift+Z"
			tipSide="right"
			disabled={!venue.canRedo}
			onclick={() => venue.redo()}
		/>
	</div>

	{#if editor.tool === 'line'}
		<fieldset class="bar options">
			<legend class="sr-only">What to draw</legend>
			{#each Object.entries(LINE_LAYERS) as [layer, name] (layer)}
				<Button
					variant="quiet"
					pressed={editor.lineLayer === layer}
					onclick={() => {
						editor.lineLayer = layer as LineLayer;
						editor.layers[layer as LineLayer] = true;
					}}>{name}</Button
				>
			{/each}
		</fieldset>
	{:else if editor.tool === 'area'}
		<fieldset class="bar options">
			<legend class="sr-only">What the area is</legend>
			{#each Object.entries(AREA_USES) as [use, name] (use)}
				<Button
					variant="quiet"
					pressed={editor.areaUse === use}
					onclick={() => (editor.areaUse = use as AreaUse)}>{name}</Button
				>
			{/each}
		</fieldset>
	{/if}
</div>

{#snippet preview()}
	<div style="position: relative; block-size: 330px; display: grid; grid-template-columns: 1fr 1fr">
		<div style="position: relative"><Self lab={demoLab()} /></div>
		<div style="position: relative"><Self lab={demoLab([], { tool: 'line' })} /></div>
	</div>
{/snippet}

<style>
	.toolbar {
		position: absolute;
		inset-block-start: 12px;
		inset-inline-start: 12px;
		display: flex;
		align-items: flex-start;
		gap: 8px;
	}

	.bar {
		display: grid;
		gap: 4px;
		padding: 6px;
		border-radius: 26px;
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	.bar > :global(button) {
		min-block-size: 40px;
		border-radius: 20px;
	}

	.bar > :global(button[aria-pressed='true']) {
		border-radius: 13px;
	}

	.bar > :global(button:active) {
		border-radius: 9px;
	}

	.bar:not(.options) > :global(button) {
		inline-size: 40px;
	}

	.bar > :global(button svg) {
		inline-size: 20px;
		block-size: 20px;
	}

	.options {
		margin-block-start: 176px;
	}

	.options > :global(button) {
		justify-content: flex-start;
	}

	hr {
		inline-size: 24px;
		margin: 4px auto;
		border: 0;
		border-block-start: 1px solid var(--border);
	}

	@container map (max-width: 800px) {
		.toolbar {
			flex-direction: column;
			inset: 8px 8px auto;
			pointer-events: none;
		}

		.bar {
			display: flex;
			max-inline-size: 100%;
			overflow-x: auto;
			pointer-events: auto;
			scrollbar-width: none;
		}

		.options {
			margin-block-start: 0;
		}

		hr {
			display: none;
		}
	}
</style>
