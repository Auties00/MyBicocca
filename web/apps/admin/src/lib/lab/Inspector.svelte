<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { AnyItem } from '@mybicocca/lab-server/protocol';
	import IconBack from '~icons/ph/arrow-left';
	import IconFind from '~icons/ph/crosshair';
	import IconPin from '~icons/ph/map-pin';
	import IconTrash from '~icons/ph/trash';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import ChangeList from './ChangeList.svelte';
	import { DEMO_ITEMS, demoLab } from './demo.ts';
	import { KIND_NAMES } from './editor.svelte.ts';
	import { keyOf } from './edits.ts';
	import { groupsOf } from './fields.ts';
	import { lengthOf } from './geometry.ts';
	import Self from './Inspector.svelte';
	import { deletion, doubledBeacons, titleOf } from './items.ts';
	import type { Lab } from './lab.ts';
	import Photo from './Photo.svelte';
	import RouteStops from './RouteStops.svelte';
	import { fullDate, when } from './when.ts';

	let { lab, item }: { lab: Lab; item: AnyItem } = $props();

	const { venue, editor, readonly, walkable } = $derived(lab);
	const key = $derived(keyOf(item));
	const groups = $derived(groupsOf(item.kind, venue));
	const fields = $derived(item.fields as unknown as Record<string, unknown>);
	const kindName = $derived(KIND_NAMES[item.kind][0]);

	const twins = $derived(
		item.kind === 'beacon' ? doubledBeacons(venue.items.beacon.values()).get(item.id) : undefined
	);
	const reading = $derived(item.kind === 'beacon' ? venue.readings.get(item.id) : undefined);
	const placed = $derived(item.kind !== 'beacon' || (item.fields.x != null && !!item.fields.floor));
	const routes = $derived(
		item.kind === 'checkpoint'
			? [...venue.items.route.values()].filter((r) => r.fields.checkpoints.includes(item.id))
			: []
	);
	const leak = $derived(
		item.kind === 'room'
			? walkable.leaks
					.get(item.fields.floor)
					?.find((l) => l.x === item.fields.x && l.y === item.fields.y)
			: undefined
	);

	const set = (values: Record<string, unknown>) =>
		venue.edit([{ op: 'set', kind: item.kind, id: item.id, fields: values }]);

	function remove() {
		venue.edit(deletion(venue, [key]));
		editor.select();
	}

	/** Puts the cursor in the name of an item that was just made. */
	function name(node: HTMLElement) {
		if (editor.fresh !== key) return;
		editor.fresh = null;
		const input = node.querySelector('input');
		input?.focus();
		input?.select();
	}
</script>

<article>
	<header>
		<Button
			variant="quiet"
			icon={IconBack}
			label="Back to the list"
			onclick={() => editor.select()}
		/>
		<h2>{titleOf(item)}</h2>
		{#if placed}
			<Button
				variant="quiet"
				icon={IconFind}
				label="Show on the map"
				onclick={() => editor.show(key)}
			/>
		{/if}
		{#if !readonly}
			<Button variant="quiet" icon={IconTrash} label="Delete this {kindName}" onclick={remove} />
		{/if}
	</header>

	<div class="body" {@attach name}>
		{#if twins}
			<p class="warning">
				{twins.map(titleOf).join(' and ')}
				{twins.length === 1 ? 'broadcasts' : 'broadcast'} the same ID, so phones can't tell them apart.
				Give one of them a new ID with the beacon maker's app, then correct it here.
			</p>
		{/if}
		{#if leak}
			<p class="warning">
				Its walkable area is {leak.squareMetres} m², so it probably spills out through a gap in the walls.
			</p>
		{/if}
		{#if item.kind === 'beacon' && !readonly && (!placed || editor.placing === item.id)}
			<Button
				icon={IconPin}
				pressed={editor.placing === item.id}
				onclick={() => (editor.placing = editor.placing === item.id ? null : item.id)}
			>
				{editor.placing === item.id ? 'Click its place on the map' : 'Put it on the map'}
			</Button>
		{/if}

		{#each groups as group, i (i)}
			<div class="group">
				{#if group.title}<h3>{group.title}</h3>{/if}
				{#each group.fields as spec (spec.name)}
					<div class={['cell', spec.width]}>
						<Field
							{spec}
							{readonly}
							value={fields[spec.name]}
							onchange={(value) => set({ [spec.name]: value })}
						/>
					</div>
				{/each}
			</div>
		{/each}

		{#if item.kind === 'beacon'}
			<div class="block">
				<h3>Battery and signal</h3>
				{#if reading}
					<dl>
						{#if reading.battMv != null}<dt>Battery</dt>
							<dd>{(reading.battMv / 1000).toFixed(2)} V</dd>{/if}
						{#if reading.tempC != null}<dt>Temperature</dt>
							<dd>{Math.round(reading.tempC)} °C</dd>{/if}
						{#if reading.rssi != null}<dt>Signal</dt>
							<dd>{reading.rssi} dBm</dd>{/if}
						<dt>Last heard</dt>
						<dd title={fullDate(reading.seenAtMs)}>{when(reading.seenAtMs)}</dd>
					</dl>
				{:else}<p>No phone has reported hearing it yet.</p>{/if}
				{#if item.fields.batteryResetAtMs}
					<p>Battery changed {when(item.fields.batteryResetAtMs)}</p>
				{/if}
				{#if !readonly}
					<Button onclick={() => set({ batteryResetAtMs: Date.now() })}>
						I've just changed the battery
					</Button>
				{/if}
			</div>
			<div class="block">
				<h3>Photo</h3>
				<Photo {lab} beacon={item} />
			</div>
		{:else if item.kind === 'route'}
			<RouteStops {lab} route={item} />
		{:else if item.kind === 'checkpoint' && routes.length > 0}
			<p>
				In {routes.length === 1 ? 'route' : 'routes'}
				{#each routes as route, i (route.id)}{i ? ', ' : ''}<button
						class="link"
						onclick={() => editor.show(keyOf(route))}>{route.fields.name}</button
					>{/each}
			</p>
		{:else if item.kind === 'line'}
			<p>{lengthOf(item.fields.points).toFixed(2)} m long, on floor {item.fields.floor}</p>
			{#if !readonly}
				<p>
					Drag a corner to move it, double-click the line to add one, Alt-click a corner to remove
					it.
				</p>
			{/if}
		{:else if item.kind === 'area' && !readonly}
			<p>
				Corrections win over what the walls say. Where two overlap, the newer one wins. Drag a
				corner to move it, double-click an edge to add one, Alt-click a corner to remove it.
			</p>
		{/if}

		{#key key}
			<details>
				<summary>History</summary>
				<ChangeList {lab} of={key} />
			</details>
		{/key}
	</div>
</article>

{#snippet preview()}
	{@const demo = demoLab(['beacon b1'])}
	<div style="display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start">
		{#each ['b1', 'c0', 'r1', 'hall-1'] as shown (shown)}
			<div style="inline-size: 320px">
				<Self lab={demo} item={DEMO_ITEMS.find((i) => i.id === shown)!} />
			</div>
		{/each}
		<div style="inline-size: 320px">
			<Self lab={demoLab([], { readonly: true })} item={DEMO_ITEMS.find((i) => i.id === 'c0')!} />
		</div>
	</div>
{/snippet}

<style>
	header {
		position: sticky;
		inset-block-start: 0;
		z-index: var(--z-raised);
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 8px;
		background: var(--surface);
	}

	h2 {
		flex: 1;
		min-inline-size: 0;
		overflow: hidden;
		font: var(--type-title-s);
		letter-spacing: normal;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	h3 {
		font: var(--type-ui-strong);
		letter-spacing: normal;
	}

	.body {
		display: grid;
		gap: 20px;
		padding: 4px 16px 24px;
	}

	.body > :global(button) {
		justify-self: start;
	}

	.group {
		display: grid;
		grid-template-columns: repeat(6, minmax(0, 1fr));
		gap: 10px 8px;
	}

	.group h3,
	.cell {
		grid-column: 1 / -1;
	}

	.cell.half {
		grid-column: span 3;
	}

	.cell.third {
		grid-column: span 2;
	}

	.block {
		display: grid;
		justify-items: start;
		gap: 6px;
	}

	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 2px 16px;
		font: var(--type-ui);
		font-variant-numeric: tabular-nums;
	}

	dt,
	p {
		color: var(--text-muted);
	}

	dd {
		margin: 0;
	}

	p {
		font: var(--type-meta);
		text-wrap: pretty;
	}

	.warning {
		padding: 8px 12px;
		border-radius: var(--r-xs);
		background: var(--warning-container);
		color: var(--on-warning-container);
	}

	.link {
		color: var(--accent-text);
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	summary {
		min-block-size: 32px;
		align-content: center;
		font: var(--type-ui-strong);
		cursor: pointer;
	}
</style>
