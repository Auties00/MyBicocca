<script lang="ts" module>
	export { preview };

	const MOST_FACES = 5;
</script>

<script lang="ts">
	import type { Device, Grid, Present } from '@mybicocca/lab-server/protocol';
	import { count } from '#lib/app/words.ts';
	import { attention, isPressing } from '#lib/lab/attention.ts';
	import { crowdedItems, demoServer } from '#lib/lab/demo.ts';
	import { demoCrowd, demoSite } from '#lib/people/demo.ts';
	import type { Crowd } from '#lib/people/crowd.ts';
	import { when } from '#lib/when.ts';
	import Building from './Building.svelte';
	import { factsOf, mounting, recorded, walkable, wallsOf, type Facts } from './facts.ts';
	import Rolling from '#lib/ui/Rolling.svelte';
	import Ghost from '#lib/ui/Ghost.svelte';
	import Face from './HomeFace.svelte';
	import Card from '#lib/ui/Card.svelte';
	import Self from './LabsCard.svelte';

	interface Props {
		crowd: Crowd;
		present: readonly Present[];
		/** Undefined while they are loaded. */
		facts: readonly Facts[] | undefined;
		/** By building and floor, as SVG path data. */
		walls: ReadonlyMap<string, ReadonlyMap<string, string>>;
		/** The paired phones and computers, for those who may see them. */
		devices?: readonly Device[];
		/** The walkable areas by building, once they are known. */
		grids?: ReadonlyMap<string, readonly Grid[]>;
		/** Nobody could load it, which is said somewhere else. */
		failed?: boolean;
	}

	let { crowd, present, facts, walls, devices, grids, failed = false }: Props = $props();

	const buildings = $derived(crowd.me.buildings);
	const phones = $derived(devices?.filter((d) => d.model !== 'computer').length);
	const toCheck = (f: Facts) =>
		attention(f.beacons, f.readings).filter((e) => e.concerns.some(isPressing)).length;
</script>

<Card look="labs" title="Labs" page="/lab">
	{#snippet mark()}
		{#each buildings as b (b)}<span class="building">{b}</span>{/each}
	{/snippet}
	{#snippet aside()}
		{#if present.length > 0}
			<span class="there"><i></i><span><Rolling text="{present.length} there now" /></span></span>
			<span class="faces">
				{#each present.slice(0, MOST_FACES) as p (p.id)}
					<Face
						{crowd}
						login={p.id}
						name={p.name}
						device={p.kind === 'device'}
						size={26}
						connected
						page="/lab"
					/>
				{/each}
			</span>
		{:else}
			<span>Nobody there now</span>
		{/if}
	{/snippet}

	{#each facts ?? [] as f (f.building)}
		{@const beacons = mounting(f.beacons, toCheck(f))}
		{@const areas = grids?.get(f.building)}
		{#if buildings.length > 1}<h3>{f.building}</h3>{/if}
		<div class="drawing">
			{#if f.floors.length > 0}
				<Building facts={f} walls={walls.get(f.building) ?? new Map()} />
			{:else}
				<p>Nothing is drawn yet.</p>
			{/if}
		</div>
		<dl class="figures">
			<div>
				<dt><Rolling text={count(f.beacons.length, 'beacon')} /></dt>
				<dd class={{ bad: beacons.bad }}>
					<Rolling text={f.beacons.length > 0 ? beacons.text : 'None added yet'} />
				</dd>
			</div>
			{#if f.recordings}
				{@const long = recorded(f.recordings)}
				<div>
					<dt>
						<Rolling text={count(f.recordings.length, 'recording')} />{#if long}<span>, {long}</span
							>{/if}
					</dt>
					<dd>
						{f.recordings.length > 0
							? `Last sent ${when(f.recordings[0].uploadedAtMs)}`
							: 'None sent yet'}
					</dd>
				</div>
			{/if}
			<div>
				<dt>
					{phones === undefined ? count(f.floors.length, 'floor') : count(phones, 'paired phone')}
				</dt>
				{#if areas}<dd>{walkable(areas)}</dd>{/if}
			</div>
		</dl>
	{:else}
		{#if !failed}
			<Ghost label="Loading the building" height={380} plain />
		{/if}
	{/each}
</Card>

{#snippet preview()}
	{@const { api, account } = demoServer({ items: crowdedItems() })}
	{@const us = demoCrowd()}
	{#await Promise.all( [factsOf('Demo', api, us.may), wallsOf(api), account.devices()] ) then [some, paths, paired]}
		<div style="display: grid; gap: 16px; max-inline-size: 690px">
			<Self
				crowd={us}
				present={demoSite().present}
				facts={[some]}
				walls={new Map([['Demo', paths]])}
				devices={paired}
				grids={new Map([['Demo', []]])}
			/>
			<Self
				crowd={us}
				present={[]}
				facts={[{ ...some, floors: [], beacons: [], recordings: [] }]}
				walls={new Map()}
			/>
			<Self crowd={us} present={[]} facts={undefined} walls={new Map()} />
		</div>
	{/await}
{/snippet}

<style>
	.building {
		padding: 2px 10px;
		border-radius: 99px;
		background: color-mix(in srgb, var(--on-container) 9%, transparent);
		color: var(--on-container);
		font: var(--type-label);
	}

	.there,
	.faces {
		display: flex;
		align-items: center;
	}

	.there {
		gap: 7px;
		color: var(--success);
		white-space: nowrap;
	}

	.there > i {
		inline-size: 7px;
		block-size: 7px;
		border-radius: 50%;
		background: currentcolor;
	}

	.faces {
		--ring: #251318;
	}

	.faces > :global(* + *) {
		margin-inline-start: -6px;
	}

	h3 {
		font: var(--type-ui-strong);
	}

	/* Above the link of the card, as its floors are links; the rest of it lets clicks through. */
	.drawing {
		position: relative;
		z-index: 2;
		pointer-events: none;
		display: grid;
		flex: 1;
		align-content: center;
		justify-items: center;
		min-block-size: 120px;
		padding-block: 6px;
	}

	dl {
		--line: color-mix(in srgb, var(--text) 10%, transparent);
		display: grid;
		grid-auto-columns: minmax(0, 1fr);
		grid-auto-flow: column;
		padding-block-start: 14px;
		border-block-start: 1px solid var(--line);
	}

	dl > div + div {
		padding-inline-start: 16px;
		border-inline-start: 1px solid var(--line);
	}

	dl > div {
		padding-inline-end: 12px;
	}

	dt {
		color: var(--text);
		font-weight: 500;
	}

	dt > span {
		color: var(--text-muted);
		font-weight: 400;
	}

	dd {
		margin-block-start: 2px;
	}

	.bad {
		color: var(--danger);
	}

	@media (max-width: 600px) {
		dl {
			grid-auto-flow: row;
			gap: 12px;
		}

		dl > div + div {
			padding: 0;
			border: 0;
		}
	}
</style>
