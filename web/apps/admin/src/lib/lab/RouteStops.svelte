<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Item } from '@mybicocca/lab-server/protocol';
	import IconDown from '~icons/material-symbols/keyboard-arrow-down';
	import IconUp from '~icons/material-symbols/keyboard-arrow-up';
	import IconX from '~icons/material-symbols/close';
	import Button from '#lib/ui/Button.svelte';
	import { DEMO_ITEMS, demoLab } from './demo.ts';
	import type { Lab } from './lab.ts';
	import Self from './RouteStops.svelte';

	let { lab, route }: { lab: Lab; route: Item<'route'> } = $props();

	const { venue, editor, readonly } = $derived(lab);
	const stops = $derived(route.fields.checkpoints);

	const set = (checkpoints: string[]) =>
		venue.edit([{ op: 'set', kind: 'route', id: route.id, fields: { checkpoints } }]);

	/** Straight lines between checkpoints of one floor; stairs between floors aren't counted. */
	const metres = $derived(
		stops.reduce((sum, id, i) => {
			const [a, b] = [stops[i - 1], id].map((c) => venue.get('checkpoint', c)?.fields);
			return a && b && a.floor === b.floor ? sum + Math.hypot(a.x - b.x, a.y - b.y) : sum;
		}, 0)
	);
</script>

<div class="stops">
	<h3>Checkpoints in walking order</h3>
	{#if stops.length > 1}<p>About {Math.round(metres)} m, without the stairs</p>{/if}
	<ol role="list">
		{#each stops as id, i (i)}
			{@const checkpoint = venue.get('checkpoint', id)}
			<li>
				<span class="n">{i + 1}</span>
				{#if checkpoint}
					<button class="name" onclick={() => editor.show(`checkpoint ${id}`)}>
						{checkpoint.fields.name}
						<span>Floor {checkpoint.fields.floor}</span>
					</button>
				{:else}<span class="name">Deleted checkpoint</span>{/if}
				{#if !readonly}
					<Button
						variant="quiet"
						icon={IconUp}
						label="Move up"
						disabled={i === 0}
						onclick={() => set(stops.toSpliced(i - 1, 2, id, stops[i - 1]))}
					/>
					<Button
						variant="quiet"
						icon={IconDown}
						label="Move down"
						disabled={i === stops.length - 1}
						onclick={() => set(stops.toSpliced(i, 2, stops[i + 1], id))}
					/>
					<Button
						variant="quiet"
						icon={IconX}
						label="Remove from the route"
						onclick={() => set(stops.toSpliced(i, 1))}
					/>
				{/if}
			</li>
		{/each}
	</ol>
	{#if !readonly}
		<Button
			pressed={editor.routing === route.id}
			onclick={() => editor.route(editor.routing === route.id ? null : route.id)}
		>
			{editor.routing === route.id ? 'Done adding' : 'Add checkpoints on the map'}
		</Button>
	{/if}
</div>

{#snippet preview()}
	<div style="inline-size: 320px">
		<Self lab={demoLab()} route={DEMO_ITEMS.find((i) => i.kind === 'route')!} />
	</div>
{/snippet}

<style>
	.stops {
		display: grid;
		justify-items: start;
		gap: 6px;
	}

	h3 {
		font: var(--type-title-s);
	}

	p,
	.name span,
	.n {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	ol {
		inline-size: 100%;
	}

	li {
		display: flex;
		align-items: center;
		gap: 2px;
	}

	.n {
		inline-size: 24px;
		font-variant-numeric: tabular-nums;
	}

	.name {
		flex: 1;
		min-block-size: 32px;
		padding-inline: 6px;
		border-radius: var(--r-xs);
		font: var(--type-ui);
		text-align: start;
	}

	button.name:hover {
		background: var(--surface-hover);
	}
</style>
