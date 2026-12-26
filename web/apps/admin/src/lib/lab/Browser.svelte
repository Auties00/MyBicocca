<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { AnyItem, Kind } from '@mybicocca/lab-server/protocol';
	import IconSearch from '~icons/ph/magnifying-glass';
	import IconPlus from '~icons/ph/plus';
	import IconWarning from '~icons/ph/warning';
	import Button from '#lib/ui/Button.svelte';
	import Self from './Browser.svelte';
	import ChangeList from './ChangeList.svelte';
	import { demoLab } from './demo.ts';
	import { STATUSES } from './editor.svelte.ts';
	import { keyOf } from './edits.ts';
	import { byTitle, doubledBeacons, freeName, matches, titleOf } from './items.ts';
	import type { Lab } from './lab.ts';

	let { lab }: { lab: Lab } = $props();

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

	const doubled = $derived(doubledBeacons(venue.items.beacon.values()));

	const itemsOf = (kind: Kind) =>
		[...(venue.items[kind] as ReadonlyMap<string, AnyItem>).values()].sort(byTitle);

	const floorOf = (item: AnyItem): string | null => {
		if (item.kind === 'beacon' && (item.fields.x == null || !item.fields.floor)) return null;
		return (item.fields as { floor?: string }).floor ?? null;
	};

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
		editor.routing = id;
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

	<div id="{id}-list" class="list" role={query.trim() ? undefined : 'tabpanel'}>
		{#if tab === 'changes' && !query.trim()}
			<ChangeList {lab} />
		{:else}
			{#if tab === 'route' && !query.trim() && !readonly}
				<Button variant="quiet" icon={IconPlus} onclick={newRoute}>New route</Button>
			{/if}
			{#each groups as group (group.title)}
				{#if group.title}
					<h3>{group.title} <span>{group.items.length}</span></h3>
				{/if}
				<ul role="list">
					{#each group.items as item (item.id)}
						<li>
							<button onclick={() => editor.show(keyOf(item))}>
								<span class="name">{titleOf(item)}</span>
								{#if item.kind === 'beacon' && doubled.has(item.id)}
									<span class="flag"><IconWarning aria-hidden="true" />Same ID as another</span>
								{/if}
								<span class="detail">{detail(item)}</span>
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
	<div style="inline-size: 340px; block-size: 420px; display: grid"><Self lab={demoLab()} /></div>
{/snippet}

<style>
	.browser {
		display: grid;
		grid-template-rows: auto auto 1fr;
		min-block-size: 0;
		block-size: 100%;
	}

	.search {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 12px 12px 8px;
		padding-inline: 10px;
		border-radius: var(--r-xs);
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--hairline-strong);
		color: var(--text-muted);
	}

	.search:focus-within {
		outline: 2px solid var(--focus);
		outline-offset: -1px;
	}

	.search input {
		flex: 1;
		min-inline-size: 0;
		min-block-size: 34px;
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
		overflow-x: auto;
		scrollbar-width: none;
		padding-inline: 8px;
		border-block-end: 1px solid var(--hairline);
	}

	.tabs button {
		position: relative;
		padding: 8px 7px;
		color: var(--text-muted);
		font: var(--type-meta);
		font-weight: 500;
	}

	.tabs button:hover,
	.tabs button[aria-selected='true'] {
		color: var(--text);
	}

	.tabs button[aria-selected='true']::after {
		content: '';
		position: absolute;
		inset: auto 7px -1px;
		block-size: 2px;
		border-radius: 1px;
		background: var(--accent);
	}

	.list {
		overflow-y: auto;
		min-block-size: 0;
		padding: 4px 12px 16px;
	}

	.list > :global(button) {
		margin-block: 6px;
	}

	h3 {
		position: sticky;
		inset-block-start: -4px;
		padding: 10px 8px 4px;
		background: var(--surface);
		font: var(--type-ui-strong);
		letter-spacing: normal;
	}

	h3 span {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	li button {
		display: flex;
		align-items: center;
		gap: 8px;
		inline-size: 100%;
		min-block-size: 32px;
		padding-inline: 8px;
		border-radius: var(--r-xs);
		font: var(--type-ui);
		text-align: start;
	}

	li button:hover {
		background: var(--state-hover);
	}

	.detail {
		margin-inline-start: auto;
		color: var(--text-muted);
		font: var(--type-meta);
		font-variant-numeric: tabular-nums;
	}

	.flag {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: var(--danger);
		font: var(--type-meta);
	}

	p {
		padding: 16px 8px;
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}

	@media (pointer: coarse) {
		li button {
			min-block-size: 44px;
		}
	}
</style>
