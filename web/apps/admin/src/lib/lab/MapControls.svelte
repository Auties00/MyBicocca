<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import IconArrowsOut from '~icons/ph/arrows-out-bold';
	import IconMinus from '~icons/ph/minus-bold';
	import IconPlus from '~icons/ph/plus-bold';
	import IconStack from '~icons/ph/stack-fill';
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
		['Corridor', '--area-corridor'],
		['Room', '--area-room'],
		['Stairs', '--area-stairs'],
		['Lift', '--area-lift']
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
			label="Show the whole building"
			keys="0"
			onclick={() => onfloor(null)}
		/>
	</div>

	<div class="group zoom">
		<Button
			variant="quiet"
			icon={IconMinus}
			label="Zoom out"
			keys="−"
			onclick={() => onzoom(1 / 1.4)}
		/>
		<Button variant="quiet" icon={IconPlus} label="Zoom in" keys="+" onclick={() => onzoom(1.4)} />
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
		inset-inline: 12px calc(12px + var(--cover, 0px));
		inset-block-end: 12px;
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		pointer-events: none;
	}

	.group {
		display: flex;
		gap: 2px;
		padding: 5px;
		border-radius: 18px;
		background: var(--surface);
		box-shadow: var(--elev-1);
		pointer-events: auto;
	}

	.group > :global(button) {
		min-inline-size: 38px;
		min-block-size: 38px;
		border-radius: 13px;
	}

	.position {
		align-items: center;
		margin-inline-start: auto;
		padding-inline: 16px;
		color: var(--text-muted);
		font: var(--type-meta);
		pointer-events: none;
	}

	.layers {
		position-area: block-start span-inline-end;
		position: fixed;
		inset: auto;
		margin: 0 0 10px;
		min-inline-size: 220px;
		padding: 8px;
		border-radius: var(--r-md);
		background: var(--surface-raised);
		box-shadow: var(--elev-overlay);
		color: var(--text);
		font: var(--type-ui);
	}

	.layers label {
		display: flex;
		align-items: center;
		gap: 12px;
		min-block-size: 36px;
		padding-inline: 10px;
		border-radius: var(--r-xs);
	}

	.layers label:hover {
		background: var(--surface-hover);
	}

	.layers input {
		inline-size: 18px;
		block-size: 18px;
	}

	.layers ul {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 4px 12px;
		margin: 6px 12px 8px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.layers li {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.layers p {
		max-inline-size: 26ch;
		margin: 8px 12px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.swatch {
		inline-size: 12px;
		block-size: 12px;
		border-radius: 4px;
	}

	/* On a small screen two fingers zoom, and the coordinates would cover the map. */
	@container map (max-width: 800px) {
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
