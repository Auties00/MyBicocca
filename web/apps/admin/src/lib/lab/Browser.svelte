<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { AnyItem, Kind } from '@mybicocca/lab-server/protocol';
	import { tick } from 'svelte';
	import IconNext from '~icons/ph/caret-right-bold';
	import IconSearch from '~icons/ph/magnifying-glass-bold';
	import IconPlus from '~icons/ph/plus-bold';
	import IconWarning from '~icons/ph/warning-fill';
	import Button from '#lib/ui/Button.svelte';
	import { attention, isPressing } from './attention.ts';
	import Attention from './Attention.svelte';
	import BeaconFigure from './beacon/BeaconFigure.svelte';
	import type { Flights } from './beacon/flight.svelte.ts';
	import Self from './Browser.svelte';
	import ChangeList from './ChangeList.svelte';
	import { demoLab } from './demo.ts';
	import { STATUSES } from './editor.svelte.ts';
	import { keyOf } from './edits.ts';
	import {
		byTitle,
		doubledBeacons,
		floorOf,
		freeName,
		matches,
		printOf,
		titleOf
	} from './items.ts';
	import type { Lab } from './lab.ts';
	import Face from './Face.svelte';
	import { namedTogether, openedBy } from './others.ts';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { lateUnsaved } from './unsaved.svelte.ts';

	interface Props {
		lab: Lab;
		/** Takes a beacon from its row to its details and back. */
		flights?: Flights;
	}

	let { lab, flights }: Props = $props();

	const { venue, editor, readonly } = $derived(lab);
	const id = $props.id();

	type Tab = 'beacon' | 'checkpoint' | 'route' | 'room' | 'changes';
	const TABS: [Tab, string][] = [
		['beacon', 'Beacons'],
		['checkpoint', 'Checkpoints'],
		['route', 'Routes'],
		['room', 'Rooms'],
		['changes', 'Changes']
	];
	const SEARCHED: Kind[] = ['beacon', 'checkpoint', 'route', 'room'];

	let query = $state('');
	let tab = $state<Tab>('beacon');
	/** Shows only the beacons with something to check. */
	let checking = $state(false);
	let list = $state<HTMLElement>();

	const concerns = $derived(attention(venue.items.beacon.values(), venue.readings));
	const pressing = $derived(concerns.filter((e) => e.concerns.some(isPressing)).length);
	const incomplete = $derived(concerns.length - pressing);

	async function check(on: boolean) {
		checking = on;
		await tick();
		if (list) list.scrollTop = 0;
		list?.querySelector<HTMLElement>(on ? 'button' : '.concerns')?.focus({ preventScroll: true });
	}

	const unsaved = lateUnsaved(() => venue);
	const others = $derived(openedBy(venue, lab.me.id));
	const doubled = $derived(doubledBeacons(venue.items.beacon.values()));

	const itemsOf = (kind: Kind) =>
		[...(venue.items[kind] as ReadonlyMap<string, AnyItem>).values()].sort(byTitle);

	const groups = $derived.by((): { title: string; items: AnyItem[] }[] => {
		if (query.trim())
			return SEARCHED.map((kind) => ({
				title: TABS.find(([t]) => t === kind)![1],
				items: itemsOf(kind).filter((i) => matches(i, query))
			})).filter((g) => g.items.length > 0);
		if (tab === 'changes') return [];
		const all = itemsOf(tab);
		if (tab === 'route') return [{ title: '', items: all }];
		const shown = tab === 'room' ? all.filter((r) => titleOf(r) !== 'corridor') : all;
		const byFloor = Map.groupBy(shown, floorOf);
		const level = (floor: string | null) =>
			floor === null ? -Infinity : (venue.get('floor', floor)?.fields.level ?? -Infinity);
		return [...byFloor]
			.sort(([a], [b]) => level(b) - level(a))
			.map(([floor, items]) => ({
				title: floor === null ? 'Not on the map' : `Floor ${floor}`,
				items
			}));
	});

	function detail(item: AnyItem): string {
		switch (item.kind) {
			case 'beacon': {
				if (item.fields.status !== 'mounted') return STATUSES[item.fields.status];
				const mv = venue.readings.get(item.id)?.battMv;
				return mv == null ? '' : `${(mv / 1000).toFixed(2)} V`;
			}
			case 'checkpoint':
				return item.fields.measured ? '' : 'Not measured';
			case 'route':
				return `${item.fields.checkpoints.length} checkpoints`;
			case 'room':
				return titleOf(item) === item.fields.use ? '' : item.fields.use;
			default:
				return '';
		}
	}

	function newRoute() {
		const id = crypto.randomUUID();
		const name = freeName(
			'R',
			[...venue.items.route.values()].map((r) => r.fields.name)
		);
		venue.edit([{ op: 'set', kind: 'route', id, fields: { name, checkpoints: [] } }]);
		editor.made(`route ${id}`);
		editor.route(id);
	}

	function searchKey(event: KeyboardEvent) {
		if (event.key === 'Escape') query = '';
		else if (event.key === 'Enter' && groups[0]) editor.show(keyOf(groups[0].items[0]));
	}

	/** Arrow keys move between tabs. */
	function tabKey(event: KeyboardEvent) {
		const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
		if (!step) return;
		event.preventDefault();
		event.stopPropagation();
		const next = (TABS.findIndex(([t]) => t === tab) + step + TABS.length) % TABS.length;
		tab = TABS[next][0];
		document.getElementById(`${id}-${tab}`)?.focus();
	}
</script>

<div class="browser">
	<label class="search">
		<IconSearch aria-hidden="true" />
		<input
			type="search"
			placeholder="Search"
			aria-label="Search beacons, checkpoints, routes and rooms"
			bind:value={query}
			onkeydown={searchKey}
		/>
	</label>

	{#if !query.trim()}
		<div class="tabs" role="tablist" aria-label="What to list">
			{#each TABS as [key, name] (key)}
				<button
					id="{id}-{key}"
					role="tab"
					aria-selected={tab === key}
					aria-controls="{id}-list"
					tabindex={tab === key ? 0 : -1}
					onclick={() => (tab = key)}
					onkeydown={tabKey}>{name}</button
				>
			{/each}
		</div>
	{/if}

	<div
		id="{id}-list"
		class="list"
		bind:this={list}
		role={query.trim() ? undefined : 'tabpanel'}
		{@attach flights?.list}
	>
		{#if tab === 'changes' && !query.trim()}
			<ChangeList {lab} />
		{:else if tab === 'beacon' && checking && !query.trim()}
			<Attention {lab} entries={concerns} {flights} onback={() => check(false)} />
		{:else}
			{#if tab === 'beacon' && !query.trim() && concerns.length > 0}
				<button class={['concerns', { calm: pressing === 0 }]} onclick={() => check(true)}>
					{#if pressing > 0}<IconWarning aria-hidden="true" />{/if}
					<span>
						{#if pressing > 0}
							<span class="figures">{pressing}</span>
							{pressing === 1 ? 'needs' : 'need'} attention
						{/if}
						{#if incomplete > 0}
							<small>
								<span class="figures">{incomplete}</span>
								{pressing > 0 ? 'more without' : 'without'} a photo or wall side
							</small>
						{/if}
					</span>
					<IconNext class="next" aria-hidden="true" />
				</button>
			{/if}
			{#if tab === 'route' && !query.trim() && !readonly}
				<Button variant="quiet" icon={IconPlus} onclick={newRoute}>New route</Button>
			{/if}
			{#each groups as group (group.title)}
				{#if group.title}
					<h3>{group.title} <span>{group.items.length}</span></h3>
				{/if}
				<ul role="list">
					{#each group.items as item (item.id)}
						{@const key = keyOf(item)}
						{@const there = others.get(key)}
						{@const twin = item.kind === 'beacon' && doubled.has(item.id)}
						<li>
							<button class={['row', item.kind]} data-key={key} onclick={() => editor.show(key)}>
								{#if item.kind === 'beacon'}
									<span
										class={['picture', { away: flights?.aloft.has(`row ${item.id}`) }]}
										{@attach flights?.row(item.id)}
									>
										<BeaconFigure
											id={item.id}
											print={printOf(item)}
											size={40}
											off={item.fields.status !== 'mounted'}
											waiting={unsaved().has(key)}
										/>
									</span>
								{:else if item.kind === 'checkpoint'}
									<svg
										class={['tape', { planned: !item.fields.measured }]}
										viewBox="-10 -10 20 20"
										aria-hidden="true"
									>
										<path
											d="M-2.2 -8H2.2V-2.2H8V2.2H2.2V8H-2.2V2.2H-8V-2.2H-2.2Z"
											transform="rotate(45)"
										/>
									</svg>
								{/if}
								<span class="name">
									{titleOf(item)}
									{#if unsaved().has(key)}<small class="late">not saved yet</small>
									{:else if twin}
										<small class="flag"><IconWarning aria-hidden="true" />Same ID as another</small>
									{:else if item.kind === 'beacon' && item.fields.place}
										<small>{item.fields.place}</small>
									{/if}
								</span>
								{#if there}
									{@const { who: names, have } = namedTogether(
										there.map((p) => venue.nameOf(p.id))
									)}
									{@const text = `${names} ${have} this open`}
									<span class="there" {@attach tooltip(() => ({ text }))}>
										{#each there.slice(0, 3) as who (who.id)}<Face {lab} {who} size={22} />{/each}
										<span class="sr-only">{text}</span>
									</span>
								{/if}
								<span class="detail figures">{detail(item)}</span>
							</button>
						</li>
					{/each}
				</ul>
			{:else}
				<p>
					{#if query.trim()}
						Nothing called “{query.trim()}”.
					{:else if tab === 'route'}
						A route is a list of checkpoints to walk past, in order.
					{:else}
						None yet. {readonly ? '' : 'Pick the tool on the left of the map to add one.'}
					{/if}
				</p>
			{/each}
		{/if}
	</div>
</div>

{#snippet preview()}
	<div style="inline-size: 364px; block-size: 420px; display: grid"><Self lab={demoLab()} /></div>
{/snippet}

<style>
	.browser {
		display: grid;
		grid-template-rows: auto auto minmax(0, 1fr);
		min-block-size: 0;
		block-size: 100%;
	}

	.search {
		display: flex;
		align-items: center;
		gap: 10px;
		margin: 14px 14px 8px;
		padding-inline: 14px;
		border-radius: var(--r-sm);
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--border-strong);
		color: var(--text-muted);
	}

	.search:focus-within {
		box-shadow: inset 0 0 0 2px var(--focus);
	}

	.search input {
		flex: 1;
		min-inline-size: 0;
		min-block-size: 42px;
		border: 0;
		background: none;
		color: var(--text);
		font: var(--type-ui);
		outline: none;
	}

	.search input::placeholder {
		color: var(--text-muted);
	}

	.tabs {
		display: flex;
		justify-content: space-between;
		overflow-x: auto;
		scrollbar-width: none;
		padding: 0 14px 8px;
		border-block-end: 1px solid var(--border);
	}

	.tabs button {
		flex: none;
		min-block-size: 32px;
		padding-inline: 8px;
		border-radius: 10px;
		color: var(--text-muted);
		font: var(--type-meta);
		font-weight: 500;
	}

	.tabs button:hover {
		background: var(--surface-hover);
		color: var(--text);
	}

	.tabs button[aria-selected='true'] {
		background: var(--container);
		color: var(--on-container);
	}

	.tabs button:focus-visible {
		outline-offset: -2px;
	}

	.list {
		overflow-y: auto;
		min-block-size: 0;
		padding: 4px 10px 16px;
	}

	.list > :global(.button) {
		margin: 8px 6px 2px;
	}

	.concerns {
		display: flex;
		align-items: center;
		gap: 10px;
		inline-size: 100%;
		min-block-size: 44px;
		margin-block: 6px 2px;
		padding: 7px 14px;
		border-radius: var(--r-sm);
		background: var(--surface-hover);
		font: var(--type-ui-strong);
		text-align: start;
	}

	.concerns small {
		display: block;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.concerns.calm {
		background: none;
	}

	.concerns:hover {
		background: color-mix(in oklab, var(--surface-hover), var(--text) 9%);
	}

	.concerns > :global(svg) {
		flex: none;
		inline-size: 18px;
		block-size: 18px;
		color: var(--warning-graphic);
	}

	.concerns > :global(.next) {
		inline-size: 13px;
		block-size: 13px;
		margin-inline-start: auto;
		color: var(--text-muted);
	}

	h3 {
		position: sticky;
		inset-block-start: -4px;
		z-index: 1;
		padding: 10px 8px 6px;
		background: var(--surface);
		font: var(--type-title-s);
	}

	h3 span {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	/* Long lists only cost what is on screen. */
	li {
		content-visibility: auto;
		contain-intrinsic-size: auto 48px;
	}

	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		inline-size: 100%;
		min-block-size: 38px;
		padding: 4px 10px;
		border-radius: var(--r-sm);
		font: var(--type-ui);
		text-align: start;
	}

	.row:focus-visible {
		outline-offset: -2px;
	}

	.beacon {
		padding-inline-start: 6px;
	}

	.row:hover {
		--halo: var(--halo-hover);
		--halo-line: var(--halo-hover-line);
		background: var(--surface-hover);
	}

	.picture {
		display: grid;
	}

	.away {
		visibility: hidden;
	}

	.name {
		display: grid;
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	.beacon .name,
	.checkpoint .name,
	.route .name {
		font-weight: 500;
	}

	small {
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.there {
		display: flex;
		flex: none;
		margin-inline-start: auto;
	}

	.there > :global(.avatar + .avatar) {
		margin-inline-start: -6px;
	}

	.there + .detail {
		margin-inline-start: 0;
	}

	.detail {
		flex: none;
		margin-inline-start: auto;
		color: var(--text-muted);
		font: var(--type-meta);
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

	.tape {
		flex: none;
		inline-size: 20px;
		block-size: 20px;
	}

	.tape path {
		fill: var(--tape);
		stroke: var(--tape-edge);
		stroke-width: 1px;
	}

	.planned path {
		fill: none;
		stroke: var(--tape-text);
		stroke-width: 1.5px;
	}

	p {
		padding: 16px 8px;
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}

	/* A phone needs the room for the list, which has its own way back. */
	@media (max-width: 800px) {
		.browser:has(:global(.attention)) :is(.search, .tabs) {
			display: none;
		}

		.browser:has(:global(.attention)) {
			grid-template-rows: minmax(0, 1fr);
		}
	}

	@media (pointer: coarse) {
		.row {
			min-block-size: 48px;
		}

		.tabs button {
			min-block-size: 44px;
		}
	}
</style>
