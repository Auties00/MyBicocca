<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { AnyItem, Edit, Item } from '@mybicocca/lab-server/protocol';
	import IconBack from '~icons/material-symbols/arrow-back';
	import IconFind from '~icons/material-symbols/my-location-outline';
	import IconPin from '~icons/material-symbols/location-on-outline';
	import IconTrash from '~icons/material-symbols/delete-outline';
	import Button from '#lib/ui/Button.svelte';
	import Disclosure from '#lib/ui/Disclosure.svelte';
	import Field from '#lib/ui/Field.svelte';
	import Battery from './beacon/Battery.svelte';
	import {
		estimate,
		lasting,
		lifeDays,
		SLOTS,
		slotsOf,
		USUAL_INTERVAL_MS
	} from './beacon/battery.ts';
	import Code from './beacon/Code.svelte';
	import Facts, { type Fact } from './beacon/Facts.svelte';
	import BeaconFigure from './beacon/BeaconFigure.svelte';
	import { HERO, type Flights } from './beacon/flight.svelte.ts';
	import { idsOf } from './beacon/ids.ts';
	import Stage from './beacon/Stage.svelte';
	import ChangeList from './ChangeList.svelte';
	import { DEMO_ITEMS, demoLab } from './demo.ts';
	import { KIND_NAMES } from './editor.svelte.ts';
	import { keyOf } from './edits.ts';
	import { groupsOf } from './fields.ts';
	import { lengthOf } from './geometry.ts';
	import Self from './Inspector.svelte';
	import { attention } from './attention.ts';
	import FaceButton from './FaceButton.svelte';
	import { deletion, doubledBeacons, printOf, titleOf } from './items.ts';
	import { backOut } from 'svelte/easing';
	import { still } from '#lib/ui/still.ts';
	import { namedTogether, openedBy } from './others.ts';
	import type { Lab } from './lab.ts';
	import Photo from './Photo.svelte';
	import RouteStops from './RouteStops.svelte';
	import { lateUnsaved } from './unsaved.svelte.ts';
	import { fullDay, when } from '#lib/when.ts';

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

	type Tab = 'general' | 'uid' | 'ibeacon' | 'telemetry';
	const id = $props.id();
	let chosen = $state<Tab>('general');
	const ids = $derived(item.kind === 'beacon' ? idsOf(item.fields) : undefined);
	/** Only those that there is something to say about. */
	const tabs = $derived(
		(
			[
				['general', 'General', true],
				['uid', 'Eddystone UID', !!ids?.uids.length],
				['ibeacon', 'iBeacon', !!ids?.ibeacons.length],
				['telemetry', 'Telemetry', !!reading]
			] as const
		).filter(([, , shown]) => shown)
	);
	const tab = $derived(tabs.some(([t]) => t === chosen) ? chosen : 'general');

	const facts = $derived.by((): Fact[][] => {
		if (tab === 'uid')
			return ids!.uids.map(({ namespace, instance }) => [
				{ name: 'Namespace', value: namespace, code: true },
				{ name: 'Instance', value: instance, code: true }
			]);
		if (tab === 'ibeacon')
			return ids!.ibeacons.map(({ uuid, major, minor }) => [
				{ name: 'UUID', value: uuid, code: true },
				{ name: 'Major', value: major },
				{ name: 'Minor', value: minor }
			]);
		if (!reading) return [];
		const { battMv, rssi, tempC, seenAtMs } = reading;
		const all: (Fact | false)[] = [
			battMv != null && { name: 'Battery', value: `${(battMv / 1000).toFixed(2)} V` },
			tempC != null && { name: 'Temperature', value: `${Math.round(tempC)} °C` },
			rssi != null && { name: 'Signal when last heard', value: `${rssi} dBm`.replace('-', '−') },
			{ name: 'Last heard', value: when(seenAtMs) }
		];
		return [all.filter((f) => !!f)];
	});

	/** Arrow keys move between tabs. */
	function tabKey(event: KeyboardEvent & { currentTarget: HTMLElement }) {
		const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
		if (!step) return;
		event.preventDefault();
		event.stopPropagation();
		const next = (tabs.findIndex(([t]) => t === tab) + step + tabs.length) % tabs.length;
		chosen = tabs[next][0];
		(event.currentTarget.parentElement!.children[next] as HTMLElement).focus();
	}

	let scroller = $state<HTMLElement>();
	/** The halo turns a quarter of a degree a pixel, as on the phone. */
	let spin = $state(0);
	/** How much of its largest size the beacon has left, and whether its small picture stands for it. */
	let shrunk = $state(0);
	const small = $derived(shrunk > 0.85);

	function scrolled() {
		const { scrollTop } = scroller!;
		spin = scrollTop * 0.25;
		shrunk = Math.min(1, Math.max(0, scrollTop / HERO));
		if (flights) flights.spin = spin;
	}

	/** The small picture makes its own room beside the name. */
	const grow = ({ offsetWidth }: HTMLElement) => ({
		duration: still() ? 0 : 300,
		easing: backOut,
		css: (t: number) => `inline-size: ${Math.max(0, t) * offsetWidth}px; scale: ${Math.max(0, t)}`
	});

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
		{#if small && item.kind === 'beacon'}
			<span class="small" transition:grow>
				<BeaconFigure
					id={item.id}
					print={printOf(item)}
					size={38}
					chosen
					off={item.fields.status !== 'mounted'}
				/>
			</span>
		{/if}
		<div class="title">
			<h2>
				<span>{titleOf(item)}</span>
				{#if item.kind === 'beacon' && item.fields.code}<Code code={item.fields.code} />{/if}
			</h2>
			<!-- Said before both change the same field, not only after. -->
			<p role="status">
				{#if there.length > 0}
					{@const { who: names, have } = namedTogether(there.map((p) => venue.nameOf(p.id)))}
					<span class="faces">
						{#each there.slice(0, 3) as who (who.id)}<FaceButton
								{lab}
								who={who.id}
								size={18}
							/>{/each}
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
			<Stage {lab} beacon={item} {flights} {scroller} {spin} {shrunk} quiet={!!quiet} />
		{/if}
		{#if flat}
			<p class="warning">Its battery is nearly flat. Change it at the next visit.</p>
		{/if}
		{#if quiet?.days}
			<p class="warning">
				Not heard for {quiet.days === 1 ? 'a day' : `${quiet.days} days`}, though others on this
				floor were. Its battery may be flat.
			</p>
		{:else if quiet}
			<p class="warning">No phone has heard it yet, though others on this floor were heard.</p>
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

		{#if tabs.length > 1}
			<div class="tabs m-joined" role="tablist" aria-label="Details">
				{#each tabs as [key, name] (key)}
					<button
						role="tab"
						class={['m-joint', key]}
						aria-selected={tab === key}
						aria-controls="{id}-tab"
						tabindex={tab === key ? 0 : -1}
						onclick={() => (chosen = key)}
						onkeydown={tabKey}>{name}</button
					>
				{/each}
			</div>
		{/if}

		{#if tab !== 'general' && item.kind === 'beacon'}
			<div class="parts" id="{id}-tab" role="tabpanel">
				{#each facts as part, i (i)}<Facts facts={part} />{/each}
				{#if tab === 'telemetry'}{@render battery(item)}{/if}
			</div>
		{:else}
			{@render general()}
		{/if}
	</div>
</article>

{#snippet battery(beacon: Item<'beacon'>)}
	{@const guess = estimate(beacon.fields)}
	{@const life = lifeDays(beacon.fields)}
	{@const slots = slotsOf(beacon.fields).map((s) => SLOTS[s])}
	{#if !readonly || beacon.fields.batteryResetAtMs}
		<div class="battery">
			<h3>Battery <Battery fields={beacon.fields} {reading} /></h3>
			{#if beacon.fields.batteryResetAtMs}
				<p class="main">
					{#if guess}Replace by about {fullDay(guess.replaceByMs)}{:else}Changed{/if}
				</p>
				<p>Changed {when(beacon.fields.batteryResetAtMs)}</p>
			{:else}
				<p>Nobody has noted when it was changed, so how long it lasts isn't known.</p>
			{/if}
			{#if life}
				<p>
					CR2477 · {slots.join(' + ')} every {beacon.fields.intervalMs ?? USUAL_INTERVAL_MS} ms · {lasting(
						life
					)}
				</p>
			{/if}
			{#if !readonly}
				<Button onclick={() => set({ batteryResetAtMs: Date.now() })}>
					I've just changed the battery
				</Button>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet general()}
	<div class="parts" id="{id}-tab" role={tabs.length > 1 ? 'tabpanel' : undefined}>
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
			{@render battery(item)}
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

		<Disclosure title="History">
			{#key key}<ChangeList {lab} of={key} />{/key}
		</Disclosure>
	</div>
{/snippet}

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

	.small {
		display: grid;
		flex: none;
		inline-size: 38px;
		transform-origin: 0 50%;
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

	.faces > :global(button + button) {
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
		display: flex;
		align-items: center;
		gap: 9px;
		font: var(--type-title-m);
	}

	h2 > span:first-child {
		overflow: hidden;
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

	.parts {
		display: grid;
		gap: 18px;
	}

	.parts > :global(button) {
		justify-self: start;
	}

	.tabs {
		/* It scrolls, so the grid would let it shrink to nothing. */
		min-block-size: 34px;
		margin-inline: -8px;
		overflow-x: auto;
		scrollbar-width: none;
	}

	.tabs button {
		gap: 5px;
		padding-inline: 8px;
		font: var(--type-meta);
		font-weight: 500;
	}

	.tabs button:focus-visible {
		outline-offset: -2px;
	}

	.tabs button:not(.general)::before {
		inline-size: 7px;
		block-size: 7px;
		border-radius: 50%;
		background: var(--dot);
		content: '';
	}

	.uid {
		--dot: var(--uid);
	}

	.ibeacon {
		--dot: var(--ibeacon);
	}

	.telemetry {
		--dot: var(--tlm);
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

	.battery {
		display: grid;
		justify-items: start;
		gap: 5px;
		padding: 12px 14px 14px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}

	.battery h3 {
		display: flex;
		align-items: center;
		justify-content: space-between;
		inline-size: 100%;
	}

	.battery .main {
		color: var(--text);
		font: var(--type-ui);
	}

	.battery > :global(button) {
		margin-block-start: 6px;
	}

	p {
		color: var(--text-muted);
		font: var(--type-meta);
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
</style>
