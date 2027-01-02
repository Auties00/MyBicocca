<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import IconArrowsOut from '~icons/ph/arrows-out';
	import IconMinus from '~icons/ph/minus';
	import IconPlus from '~icons/ph/plus';
	import IconStack from '~icons/ph/stack';
	import Button from '#lib/ui/Button.svelte';
	import { demoLab } from './demo.ts';
	import type { Layer } from './editor.svelte.ts';
	import type { Lab } from './lab.ts';
	import Self from './MapControls.svelte';

	interface Props {
		lab: Lab;
		/** Highest first. */
		floors: string[];
		/** The floor in the middle of the view. */
		nearest: string | null;
		/** Coordinates under the pointer, or the length being drawn. */
		position: string | null;
		/** Null shows them all. */
		onfloor: (floor: string | null) => void;
		onzoom: (factor: number) => void;
	}

	let { lab, floors, nearest, position, onfloor, onzoom }: Props = $props();

	const { editor, walkable, venue } = $derived(lab);
	const id = $props.id();

	const LAYERS: [Layer, string][] = [
		['beacons', 'Beacons'],
		['checkpoints', 'Checkpoints'],
		['rooms', 'Room names'],
		['walls', 'Walls'],
		['openings', 'Doors and openings'],
		['stairs', 'Stairs'],
		['walkable', 'Walkable areas']
	];

	const CLASSES = [
		['Corridor', '--info-solid'],
		['Room', '--success-solid'],
		['Stairs', '--warning-graphic'],
		['Lift', '--violet']
	];

	const outdated = $derived(
		[...walkable.busy.keys()].length > 0 || [...venue.grids.values()].some((g) => g.stale)
	);
</script>

<div class="controls">
	<div class="group" role="group" aria-label="Floors">
		{#each floors.toReversed() as floor (floor)}
			<Button
				variant="quiet"
				pressed={nearest === floor}
				label="Show floor {floor}"
				onclick={() => onfloor(floor)}>{floor}</Button
			>
		{/each}
		<Button
			variant="quiet"
			icon={IconArrowsOut}
			label="Show the whole building (0)"
			onclick={() => onfloor(null)}
		/>
	</div>

	<div class="group zoom">
		<Button variant="quiet" icon={IconMinus} label="Zoom out (−)" onclick={() => onzoom(1 / 1.4)} />
		<Button variant="quiet" icon={IconPlus} label="Zoom in (+)" onclick={() => onzoom(1.4)} />
	</div>

	<div class="group">
		<Button variant="quiet" icon={IconStack} popovertarget="{id}-layers">Layers</Button>
		<div id="{id}-layers" popover class="layers">
			{#each LAYERS as [layer, name] (layer)}
				<label>
					<input type="checkbox" bind:checked={editor.layers[layer]} />
					{name}
				</label>
			{/each}
			{#if editor.layers.walkable}
				<ul role="list" aria-label="Colours of the walkable areas">
					{#each CLASSES as [name, token] (name)}
						<li><span class="swatch" style:background="var({token})"></span>{name}</li>
					{/each}
				</ul>
				{#if outdated}<p>Being worked out again after a change to the plan.</p>{/if}
			{/if}
		</div>
	</div>

	{#if position}<output class="group position">{position}</output>{/if}
</div>

{#snippet preview()}
	<div style="position: relative; block-size: 80px">
		<Self
			lab={demoLab()}
			floors={['2', '1', 'T']}
			nearest="1"
			position="1: 12.30, 4.05"
			onfloor={() => {}}
			onzoom={() => {}}
		/>
	</div>
{/snippet}

<style>
	.controls {
		position: absolute;
		inset-inline: 12px;
		inset-block-end: 12px;
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		pointer-events: none;
	}

	.group {
		display: flex;
		gap: 2px;
		padding: 3px;
		border-radius: var(--r-sm);
		background: var(--surface-raised);
		box-shadow: var(--elev-1);
		pointer-events: auto;
	}

	.position {
		align-items: center;
		margin-inline-start: auto;
		padding-inline: 12px;
		font: var(--type-ui);
		font-variant-numeric: tabular-nums;
		pointer-events: none;
	}

	.layers {
		position-area: block-start span-inline-end;
		position: fixed;
		inset: auto;
		margin: 0 0 8px;
		min-inline-size: 200px;
		padding: 6px;
		border-radius: var(--r-sm);
		background: var(--surface-raised);
		box-shadow: var(--elev-overlay);
		font: var(--type-ui);
	}

	.layers label {
		display: flex;
		align-items: center;
		gap: 10px;
		min-block-size: 32px;
		padding-inline: 8px;
		border-radius: var(--r-xs);
	}

	.layers label:hover {
		background: var(--state-hover);
	}

	.layers input {
		inline-size: 16px;
		block-size: 16px;
	}

	.layers ul {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 4px 12px;
		margin: 4px 8px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.layers li {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.layers p {
		max-inline-size: 24ch;
		margin: 8px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.swatch {
		inline-size: 10px;
		block-size: 10px;
		border-radius: 2px;
		opacity: 0.55;
	}

	/* On a small screen two fingers zoom, and the coordinates would cover the map. */
	@media (max-width: 800px) {
		.controls {
			inset-inline: 8px;
			inset-block-end: 8px;
		}

		.position,
		.zoom {
			display: none;
		}
	}
</style>
