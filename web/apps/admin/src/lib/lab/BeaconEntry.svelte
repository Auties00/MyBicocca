<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Item, Present } from '@mybicocca/lab-server/protocol';
	import IconWarning from '~icons/material-symbols/warning';
	import Battery from './beacon/Battery.svelte';
	import BeaconFigure from './beacon/BeaconFigure.svelte';
	import Code from './beacon/Code.svelte';
	import type { Flights } from './beacon/flight.svelte.ts';
	import Slots from './beacon/Slots.svelte';
	import Self from './BeaconEntry.svelte';
	import { crowdedItems, demoLab } from './demo.ts';
	import { STATUSES } from './editor.svelte.ts';
	import { keyOf } from './edits.ts';
	import { printOf } from './items.ts';
	import type { Lab } from './lab.ts';
	import There from './There.svelte';
	import { briefly } from '#lib/when.ts';

	interface Props {
		lab: Lab;
		beacon: Item<'beacon'>;
		flights?: Flights;
		/** A tile of the grid instead of a row of the list. */
		tile?: boolean;
		/** Says its floor, for when nothing above it does. */
		floor?: boolean;
		/** Changed here, but not saved yet. */
		waiting?: boolean;
		/** Another one broadcasts the same ID. */
		doubled?: boolean;
		/** The others who have it open. */
		there?: readonly Present[];
	}

	let {
		lab,
		beacon,
		flights,
		tile = false,
		floor = false,
		waiting = false,
		doubled = false,
		there
	}: Props = $props();

	const { venue, editor } = $derived(lab);
	const key = $derived(keyOf(beacon));
	const fields = $derived(beacon.fields);
	const reading = $derived(venue.readings.get(beacon.id));
	const up = $derived(fields.status === 'mounted');
	const signal = $derived(reading?.rssi == null ? '' : `${reading.rssi}`.replace('-', '−'));
	const where = $derived(
		[floor && (fields.floor ? `Floor ${fields.floor}` : 'Not on the map'), fields.place]
			.filter(Boolean)
			.join(' · ')
	);
</script>

{#snippet picture(size: number)}
	<span
		class={['picture', { away: flights?.aloft.has(`row ${beacon.id}`) }]}
		{@attach flights?.row(beacon.id)}
	>
		<BeaconFigure id={beacon.id} print={printOf(beacon)} {size} off={!up} {waiting} />
	</span>
{/snippet}

{#snippet charge()}
	{#if up}<Battery {fields} {reading} small={tile} />
	{:else}<span class="muted">{STATUSES[fields.status]}</span>{/if}
{/snippet}

{#snippet flag()}
	{#if waiting}<span class="late">not saved yet</span>
	{:else if doubled}
		<span class="flag"><IconWarning aria-hidden="true" />Same ID{tile ? '' : ' as another'}</span>
	{/if}
{/snippet}

<button class={['beacon', { tile }]} data-key={key} onclick={() => editor.show(key)}>
	{#if tile}
		<span class="over">
			<b>{fields.label}</b>
			{@render charge()}
		</span>
		{@render picture(68)}
		{#if waiting || doubled}{@render flag()}{:else}<Slots {fields} />{/if}
		<span class="under">
			{#if fields.code}<Code code={fields.code} />{/if}
			{#if signal}<span class="muted figures">{signal}<span class="sr-only"> dBm</span></span>{/if}
		</span>
		<span class="corner"><There {lab} who={there} size={20} /></span>
	{:else}
		{@render picture(62)}
		<span class="what">
			<span class="line">
				<b>{fields.label}</b>
				{#if fields.code}<Code code={fields.code} />{/if}
				<span class="end"><There {lab} who={there} size={20} />{@render charge()}</span>
			</span>
			<span class="line muted">
				{#if waiting || doubled}{@render flag()}
				{:else}<span class="where">{where}</span>{/if}
				{#if reading}<span class="end figures">{briefly(reading.seenAtMs)}</span>{/if}
			</span>
			<span class="line">
				<Slots {fields} />
				{#if signal}<span class="muted end figures">{signal} dBm</span>{/if}
			</span>
		</span>
	{/if}
</button>

{#snippet preview()}
	{@const demo = demoLab()}
	{@const some = [...demo.venue.items.beacon.values()]}
	{@const crowd = crowdedItems()
		.filter((i) => i.kind === 'beacon')
		.slice(6, 10)}
	<div style="display: grid; gap: 4px; inline-size: 344px">
		{#each [...some, ...crowd] as one, i (one.id)}
			<Self lab={demo} beacon={one} floor={i > 2} doubled={i === 1} waiting={i === 4} />
		{/each}
	</div>
	<div
		style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; inline-size: 344px"
	>
		{#each [...some, ...crowd] as one, i (one.id)}
			<Self lab={demo} beacon={one} tile doubled={i === 1} waiting={i === 4} />
		{/each}
	</div>
{/snippet}

<style>
	.beacon {
		display: flex;
		align-items: center;
		gap: 12px;
		inline-size: 100%;
		min-block-size: 78px;
		padding: 6px 10px 6px 6px;
		border-radius: var(--r-md);
		font: var(--type-meta);
		text-align: start;
	}

	.beacon:hover {
		--halo: var(--halo-hover);
		--halo-line: var(--halo-hover-line);
		background: var(--surface-hover);
	}

	.beacon:focus-visible {
		outline-offset: -2px;
	}

	.picture {
		display: grid;
		flex: none;
	}

	.away {
		visibility: hidden;
	}

	.what {
		flex: 1;
		display: grid;
		gap: 3px;
		min-inline-size: 0;
	}

	.line {
		display: flex;
		align-items: center;
		gap: 7px;
		min-inline-size: 0;
	}

	.end {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-inline-start: auto;
		white-space: nowrap;
	}

	b {
		overflow: hidden;
		font: var(--type-title-s);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.muted {
		color: var(--text-muted);
	}

	.where {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.flag {
		display: flex;
		align-items: center;
		gap: 5px;
		color: var(--warning);
	}

	.late {
		color: var(--text);
		font: var(--type-label);
	}

	.tile {
		position: relative;
		flex-direction: column;
		gap: 5px;
		padding: 8px;
		background: var(--surface-sunken);
	}

	.tile > .over,
	.tile > .under {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 4px;
		inline-size: 100%;
		min-inline-size: 0;
	}

	.tile > .under {
		margin-block-start: auto;
	}

	.corner {
		position: absolute;
		inset: 30px auto auto 6px;
	}
</style>
