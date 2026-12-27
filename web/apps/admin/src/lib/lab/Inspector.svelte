<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { AnyItem, Edit } from '@mybicocca/lab-server/protocol';
	import IconBack from '~icons/ph/arrow-left-bold';
	import IconFind from '~icons/ph/crosshair-bold';
	import IconPin from '~icons/ph/map-pin-fill';
	import IconTrash from '~icons/ph/trash-fill';
	import Button from '#lib/ui/Button.svelte';
	import Field from '#lib/ui/Field.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import BeaconFigure from './beacon/BeaconFigure.svelte';
	import { HERO, type Flights } from './beacon/flight.svelte.ts';
	import ChangeList from './ChangeList.svelte';
	import { DEMO_ITEMS, demoLab } from './demo.ts';
	import { KIND_NAMES } from './editor.svelte.ts';
	import { keyOf } from './edits.ts';
	import { groupsOf } from './fields.ts';
	import { lengthOf } from './geometry.ts';
	import Self from './Inspector.svelte';
	import { attention } from './attention.ts';
	import Face from './Face.svelte';
	import { deletion, doubledBeacons, printOf, titleOf } from './items.ts';
	import { namedTogether, openedBy } from './others.ts';
	import type { Lab } from './lab.ts';
	import Photo from './Photo.svelte';
	import RouteStops from './RouteStops.svelte';
	import { lateUnsaved } from './unsaved.svelte.ts';
	import { fullDate, when } from './when.ts';

	interface Props {
		lab: Lab;
		item: AnyItem;
		/** Brings a beacon here from its row or mark. */
		flights?: Flights;
	}

	let { lab, item, flights }: Props = $props();

	const { venue, editor, readonly, walkable } = $derived(lab);
	const key = $derived(keyOf(item));
	const groups = $derived(groupsOf(item.kind, venue));
	const fields = $derived(item.fields as unknown as Record<string, unknown>);
	const kindName = $derived(KIND_NAMES[item.kind][0]);

	const concerns = $derived(
		item.kind === 'beacon'
			? (attention(venue.items.beacon.values(), venue.readings).find((a) => a.beacon.id === item.id)
					?.concerns ?? [])
			: []
	);
	const twins = $derived(
		item.kind === 'beacon' ? doubledBeacons(venue.items.beacon.values()).get(item.id) : undefined
	);
	const quiet = $derived(concerns.find((c) => c.what === 'quiet'));
	const flat = $derived(concerns.some((c) => c.what === 'battery'));
	const there = $derived(openedBy(venue, lab.me.id).get(key) ?? []);
	const reading = $derived(item.kind === 'beacon' ? venue.readings.get(item.id) : undefined);
	const unsaved = lateUnsaved(() => venue);
	const waiting = $derived(unsaved().get(key));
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

	const aloft = $derived(
		!!flights && (flights.aloft.has(`row ${item.id}`) || flights.aloft.has(`mark ${item.id}`))
	);

	/** Only asked for once it is unfolded. */
	let history = $state(false);
	let scroller = $state<HTMLElement>();
	/** The halo turns a quarter of a degree a pixel, as on the phone. */
	let spin = $state(0);

	function scrolled() {
		spin = scroller!.scrollTop * 0.25;
		if (flights) flights.spin = spin;
	}

	function hero(node: HTMLElement) {
		if (flights) flights.hero = { node, scroller: scroller! };
		return () => {
			if (flights?.hero?.node === node) flights.hero = null;
		};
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

<article aria-label={titleOf(item)}>
	<header>
		<Button
			variant="quiet"
			icon={IconBack}
			label="Back to the list"
			keys="Esc"
			onclick={() => editor.select()}
		/>
		<div class="title">
			<h2>{titleOf(item)}</h2>
			<!-- Said before both change the same field, not only after. -->
			<p role="status">
				{#if there.length > 0}
					{@const { who: names, have } = namedTogether(there.map((p) => venue.nameOf(p.id)))}
					<span class="faces">
						{#each there.slice(0, 3) as who (who.id)}<Face {lab} {who} size={18} />{/each}
					</span>
					<span class="names">{names}</span>
					<span>{have} this open too</span>
				{/if}
			</p>
		</div>
		{#if placed}
			<Button
				variant="quiet"
				icon={IconFind}
				label="Show on the map"
				onclick={() => editor.show(key)}
			/>
		{/if}
		{#if !readonly}
			<Button
				variant="quiet"
				icon={IconTrash}
				label="Delete this {kindName}"
				keys="Del"
				onclick={remove}
			/>
		{/if}
	</header>

	<div class="body" bind:this={scroller} onscroll={scrolled} {@attach name}>
		{#if item.kind === 'beacon'}
			<div class="top">
				<span
					class={[
						'hero',
						{
							away: aloft,
							plain: flights?.arrivedPlainly === item.id
						}
					]}
					{@attach hero}
				>
					<BeaconFigure
						id={item.id}
						print={printOf(item)}
						size={HERO}
						turn={1}
						{spin}
						chosen
						off={item.fields.status !== 'mounted'}
						quiet={!!quiet}
					/>
				</span>
				{#if reading}
					<dl>
						{#if reading.battMv != null}
							<div>
								<dt>Battery</dt>
								<dd>{(reading.battMv / 1000).toFixed(2)} V</dd>
							</div>
						{/if}
						{#if reading.rssi != null}
							<div>
								<dt>Signal</dt>
								<dd>{`${reading.rssi}`.replace('-', '−')} dBm</dd>
							</div>
						{/if}
						{#if reading.tempC != null}
							<div>
								<dt>Temperature</dt>
								<dd>{Math.round(reading.tempC)} °C</dd>
							</div>
						{/if}
						<div {@attach tooltip(() => ({ text: fullDate(reading.seenAtMs), side: 'bottom' }))}>
							<dt>Last heard</dt>
							<dd>{when(reading.seenAtMs)}</dd>
						</div>
					</dl>
				{:else}
					<p>
						No phone has reported hearing it yet{quiet
							? ', though others on this floor were heard'
							: ''}.
					</p>
				{/if}
			</div>
		{/if}
		{#if flat}
			<p class="warning">Its battery is nearly flat. Change it at the next visit.</p>
		{/if}
		{#if quiet?.days}
			<p class="warning">
				Not heard for {quiet.days === 1 ? 'a day' : `${quiet.days} days`}, though others on this
				floor were. Its battery may be flat.
			</p>
		{/if}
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
							waiting={waiting?.has(spec.name)}
							onchange={(value) => set({ [spec.name]: value })}
						/>
					</div>
				{/each}
			</div>
		{/each}

		{#if item.kind === 'beacon'}
			{#if !readonly || item.fields.batteryResetAtMs}
				<div class="block">
					<h3>Battery</h3>
					{#if item.fields.batteryResetAtMs}
						<p>Changed {when(item.fields.batteryResetAtMs)}</p>
					{/if}
					{#if !readonly}
						<Button onclick={() => set({ batteryResetAtMs: Date.now() })}>
							I've just changed the battery
						</Button>
					{/if}
				</div>
			{/if}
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

		<details bind:open={history}>
			<summary>History</summary>
			{#if history}{#key key}<ChangeList {lab} of={key} />{/key}{/if}
		</details>
	</div>
</article>

{#snippet preview()}
	{@const demo = demoLab(['beacon b1'])}
	{@const late = demoLab(['beacon b1'], { slow: true })}
	{@const edit = { op: 'set', kind: 'beacon', id: 'b1', fields: { x: 3.4, place: 'By the lift' } }}
	<div style="display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start">
		{#each ['b1', 'c0', 'r1', 'hall-1'] as shown (shown)}
			<div style="inline-size: 364px">
				<Self lab={demo} item={DEMO_ITEMS.find((i) => i.id === shown)!} />
			</div>
		{/each}
		<!-- Two changes that the server never confirms. -->
		<div
			style="inline-size: 364px"
			{@attach () => void setTimeout(() => late.venue.edit([edit as Edit]), 100)}
		>
			<Self
				lab={late}
				item={(late.venue.get('beacon', 'b1') ?? DEMO_ITEMS.find((i) => i.id === 'b1'))!}
			/>
		</div>
		<div style="inline-size: 364px">
			<Self lab={demoLab([], { readonly: true })} item={DEMO_ITEMS.find((i) => i.id === 'c0')!} />
		</div>
	</div>
{/snippet}

<style>
	article {
		display: grid;
		grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
		block-size: 100%;
		min-block-size: 0;
		outline: none;
	}

	header {
		display: flex;
		align-items: center;
		gap: 4px;
		/* The same with and without a second line, so that nothing moves while someone types. */
		min-block-size: 62px;
		padding: 6px 12px 4px;
	}

	.title {
		flex: 1;
		min-inline-size: 0;
		padding-inline-start: 4px;
	}

	.title p {
		display: flex;
		align-items: center;
		gap: 0.35em;
		white-space: nowrap;
	}

	.faces {
		display: flex;
		flex: none;
	}

	.faces > :global(.avatar + .avatar) {
		margin-inline-start: -5px;
	}

	/* A long address gives way, not what it is about. */
	.names {
		min-inline-size: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	h2 {
		overflow: hidden;
		font: var(--type-title-m);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	h3 {
		font: var(--type-title-s);
	}

	.body {
		display: grid;
		align-content: start;
		gap: 18px;
		overflow-y: auto;
		padding: 6px 18px 24px;
	}

	.body > :global(button) {
		justify-self: start;
	}

	.top {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 18px;
	}

	.hero {
		display: grid;
	}

	.away {
		visibility: hidden;
	}

	.plain {
		animation: appear 180ms;
	}

	@keyframes appear {
		from {
			opacity: 0;
		}
	}

	.group {
		display: grid;
		grid-template-columns: repeat(6, minmax(0, 1fr));
		gap: 12px 8px;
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
		gap: 8px;
	}

	dl {
		display: grid;
		gap: 7px;
	}

	dl > div {
		inline-size: fit-content;
	}

	dt,
	p {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	dd {
		margin: 0;
		font: var(--type-ui-strong);
		line-height: 1.25;
	}

	p {
		text-wrap: pretty;
	}

	.warning {
		padding: 10px 14px;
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
		font: var(--type-title-s);
		cursor: pointer;
	}
</style>
