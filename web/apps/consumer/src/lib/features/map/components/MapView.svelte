<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import IconCaretLeft from '~icons/ph/caret-left';
	import IconCaretRight from '~icons/ph/caret-right';
	import IconCrosshair from '~icons/ph/crosshair-simple';
	import IconMinus from '~icons/ph/minus';
	import IconPlus from '~icons/ph/plus';
	import { network } from '#lib/data/network.svelte.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { rememberTabState } from '#lib/shell/tabMemory.svelte.ts';
	import IconButton from '#lib/ui/IconButton.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { BuildingData } from '../buildingData.svelte.ts';
	import { buildings, findBuilding, type BuildingCategory } from '../catalog.ts';
	import { CORNER_GAP, cornerFits } from '../cornerRoom.ts';
	import { buildingHref, mapHref, parseFilter, parseQuery, roomHref } from '../links.ts';
	import { buildingTitle } from '../names.ts';
	import { roomsCatalogQuery } from '../queries.ts';
	import { buildingPlaceId } from '../search.ts';
	import { headCrowds, sheetHeights, sheetStand, type Detent } from '../sheetHeights.ts';
	import { takeScroll } from '../sheetScroll.ts';
	import { MapState, setMapView, type Insets } from '../view.svelte.ts';
	import BuildingDetail from './BuildingDetail.svelte';
	import Directory from './Directory.svelte';
	import MapCanvas from './MapCanvas.svelte';
	import type { MapFailure } from '../failure.ts';
	import MapPanel from './MapPanel.svelte';
	import MapSheet from './MapSheet.svelte';
	import RoomDetail from './RoomDetail.svelte';
	import { compact } from '#lib/ui/media.ts';
	import { registerShortcuts } from '#lib/ui/shortcuts.svelte.ts';

	interface Props {
		/** The building code in the URL; other names for it redirect there before this renders. */
		building?: string;
		room?: string;
	}

	let { building: buildingParam, room }: Props = $props();

	/* Phones open a building, or a search from a link, with the sheet raised enough to show it. */
	function openingDetent(building: string | undefined): Detent {
		return building || parseQuery(page.url.searchParams) ? 'half' : 'peek';
	}

	/**
	 * Width of the map area from which what was opened stands beside the list it was opened from: a
	 * desktop with the sidebar open, leaving a third of the map in view.
	 */
	const SPLIT_WIDTH = 1150;

	/* Phones: the sheet's detent; its body scrolls only once raised. */
	let detent = $state<Detent>(untrack(() => openingDetent(buildingParam)));
	rememberTabState(
		'map-sheet',
		() => detent,
		(saved) => (detent = saved)
	);
	const catalog = query(() => {
		const scope = session.current;
		return scope && roomsCatalogQuery(scope);
	});
	const view = setMapView(
		new MapState(
			() => parseFilter(page.url.searchParams),
			() => !compact.current || stand === 'full',
			() => catalog.data,
			untrack(() => parseQuery(page.url.searchParams))
		)
	);

	const building = $derived(buildingParam ? findBuilding(buildingParam) : undefined);
	const data = new BuildingData(
		() => building,
		() => catalog.data
	);
	const level = $derived(room ? 'room' : buildingParam ? 'building' : 'directory');

	/** The pins, in catalogue order: the filtered buildings plus the open one. */
	const pins = $derived(
		building && !view.shown.includes(building)
			? buildings.filter((entry) => entry === building || view.shown.includes(entry))
			: view.shown
	);
	/** While searching, the pins of buildings with no match fade. */
	const dimmed = $derived.by(() => {
		if (!view.query || level !== 'directory') return [];
		const matching = new Set(view.hits.map((hit) => hit.place.building.code));
		return buildings.filter((entry) => !matching.has(entry.code)).map((entry) => entry.code);
	});

	let root = $state<HTMLDivElement>();
	let width = $state(0);
	let height = $state(0);
	let topInset = $state(0);
	let tabZone = $state(0);
	let band = $state(0);
	let leastList = $state(0);
	let panelWidth = $state(0);
	let cornerHeight = $state(0);
	let noteHeight = $state(0);
	let headHeight = $state(0);
	let collapsed = $state(false);
	let failure = $state<MapFailure>();
	let canvas = $state<ReturnType<typeof MapCanvas>>();
	const split = $derived(width >= SPLIT_WIDTH);
	const failureText = $derived(
		!failure
			? undefined
			: failure === 'device'
				? m.map_unavailable()
				: network.online
					? m.map_unavailable_basemap()
					: m.map_unavailable_offline()
	);
	/* Beside no list, on a phone or with the panel folded away, a card over the empty map says it. */
	const noteOnMap = $derived(compact.current || collapsed);
	$effect(() => {
		view.notice = noteOnMap ? undefined : failureText;
	});

	/*
	 * The shell gives the map its height once told that it fills the window, and in a low window lets
	 * its bars go, which is after the sizes above were first read. Read again before anything is laid
	 * out: told by the browser, a layout later, the sheet would first stand at the screen's foot, or
	 * leave room for a bar that covers nothing, a jump to the browser if not to the eye.
	 */
	onMount(() => {
		void tick().then(() => {
			if (!root) return;
			const probe = (name: string) =>
				root!.querySelector<HTMLElement>(`:scope > .probe.${name}`)!.offsetHeight;
			height = root.clientHeight;
			topInset = probe('top');
			tabZone = probe('tab');
			band = probe('band');
		});
	});

	/* Phones: the sheet's heights, and how far a drag holds it. */
	let directoryDetent: Detent = 'peek';
	let drag = $state<number>();
	/* What covers the top of the map: the top bar, or the offline band under it. */
	const top = $derived(Math.max(topInset, band));
	const sheetRoom = $derived({ height, top, head: headHeight, tabZone });
	const heights = $derived(sheetHeights(sheetRoom));
	const stand = $derived(sheetStand(heights, detent));
	/* Too little of the list would show under the head: raised, the sheet scrolls both. */
	const whole = $derived(compact.current && stand === 'full' && headCrowds(sheetRoom, leastList));
	const shown = $derived(drag ?? heights[detent]);
	const raised = $derived(compact.current && stand === 'full');

	function scrolled() {
		if (!root) return;
		void takeScroll(root, compact.current && !raised, () => {
			detent = 'full';
			return tick();
		});
	}

	/* A raised sheet leaves no map to recentre, nor does a lowered one on a very low screen. */
	const cornerAway = $derived(
		compact.current &&
			(detent !== 'peek' || !cornerFits({ height, top, sheet: heights.peek, corner: cornerHeight }))
	);
	/* Without a map there is nothing to zoom; without its tiles the pins still are. */
	const noCorner = $derived(cornerAway || failure === 'device' || failure === 'start');

	/* The corner's buttons follow the sheet only once it is measured, so the first layout doesn't slide them up from the screen's foot. */
	let cornerSettled = $state(false);
	$effect(() => {
		if (cornerSettled || !height || !headHeight) return;
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => (cornerSettled = true));
		});
		return () => cancelAnimationFrame(frame);
	});

	/** The level a map URL shows: `directory`, or the place id of its building or room. */
	function levelOf(params: { building?: string; room?: string } | null | undefined): string {
		if (params?.building && params.room) return `room:${params.building}/${params.room}`;
		return params?.building ? buildingPlaceId(params.building) : 'directory';
	}

	const depth = (level: string) =>
		level === 'directory' ? 0 : level.startsWith('building:') ? 1 : 2;

	/* Going up a level gives back where the user was on it: its scroll, and the row they opened. */
	beforeNavigate((navigation) => {
		const from = levelOf(navigation.from?.params);
		const to = levelOf(navigation.to?.params);
		const inMap = navigation.to?.route.id?.startsWith('/(app)/map') ?? false;
		view.returning = inMap && depth(to) < depth(from) ? { level: to, from } : undefined;
	});

	/**
	 * Focuses the row of the place just left, bringing it into view: a room's own row or its
	 * building's; for a building, its row or, among search results, the first of its rooms.
	 */
	function refocus(from: string) {
		const room = /^room:([^/]+)[/]/.exec(from);
		const selectors = room
			? [
					`[data-place="${CSS.escape(from)}"]`,
					`[data-place="${CSS.escape(buildingPlaceId(room[1]))}"]`
				]
			: [
					`[data-place="${CSS.escape(from)}"]`,
					`[data-place^="${CSS.escape(from.replace(/^building:/, 'room:'))}/"]`
				];
		for (const selector of selectors) {
			const row = root?.querySelector<HTMLElement>(selector);
			if (!row) continue;
			row.focus({ preventScroll: true });
			/* The level scrolls instead of its body in a phone's low sheet and in a low window's panel. */
			const inner = row.closest<HTMLElement>('[data-level-body]');
			const body =
				inner && getComputedStyle(inner).overflowY === 'visible'
					? inner.closest<HTMLElement>('[data-level]')
					: inner;
			if (!body) return;
			const box = row.getBoundingClientRect();
			const area = body.getBoundingClientRect();
			/* On phones the floating tab bar covers the sheet's foot. */
			const bottom = Math.min(area.bottom, innerHeight - (compact.current ? tabZone : 0));
			if (box.top < area.top) body.scrollTop -= area.top - box.top + 8;
			else if (box.bottom > bottom) body.scrollTop += box.bottom - bottom + 8;
			return;
		}
	}

	afterNavigate((navigation) => {
		const returning = view.returning;
		if (returning) {
			// Synchronously: the shell then leaves focus where this puts it.
			refocus(returning.from);
			view.returning = undefined;
		}
		const params = navigation.to?.params ?? {};
		const next = params.room ? 'room' : params.building ? 'building' : 'directory';
		const previous = navigation.from?.params?.room
			? 'room'
			: navigation.from?.params?.building
				? 'building'
				: 'directory';
		if (navigation.type === 'enter' || next === previous) {
			if (navigation.type === 'enter') detent = openingDetent(params.building);
			return;
		}
		if (previous === 'directory') directoryDetent = detent;
		if (next === 'directory') detent = directoryDetent;
		else if (next === 'building' && previous === 'directory') detent = 'half';
		else if (detent === 'peek') detent = 'half';
	});

	/** What covers the map, so the selection is framed in the part left uncovered. */
	const insets = $derived.by((): Insets => {
		const note = failure && noteOnMap ? noteHeight : 0;
		if (compact.current) {
			/* Raised all the way the sheet leaves no map to frame in: the framing stays as it was. */
			const covered = heights[detent === 'full' ? 'half' : detent];
			/* The recentre button stands on the sheet's edge; hidden, it needs no room. */
			const corner = cornerAway ? 0 : cornerHeight;
			return {
				top: top + 12 + note,
				right: 12,
				bottom: covered + CORNER_GAP + corner,
				left: 12
			};
		}
		return {
			top: Math.max(24, band + 8) + note,
			right: 72,
			bottom: 24,
			left: collapsed ? 24 : panelWidth + 40
		};
	});

	function setFilter(filter: BuildingCategory[]) {
		const href = room
			? roomHref(building?.code ?? '', room, filter)
			: building
				? buildingHref(building.code, filter)
				: mapHref(filter);
		void goto(href, { replace: true, reset: false });
	}

	function select(code: string) {
		if (code === building?.code && level === 'building') {
			if (compact.current && detent === 'peek') detent = 'half';
			return;
		}
		void goto(buildingHref(code, view.filter), { replace: level !== 'directory' });
	}

	function hover(code: string, inside: boolean) {
		if (inside) {
			view.hoveredRow = undefined;
			view.hovered = code;
		} else if (view.hoveredRow === undefined && view.hovered === code) {
			view.hovered = undefined;
		}
	}

	/* On phones a tap on the map lowers the sheet, then closes the building. */
	function background() {
		if (!compact.current) return;
		if (detent !== 'peek') detent = 'peek';
		else if (level !== 'directory') void goto(mapHref(view.filter));
	}

	function up() {
		if (level === 'room' && building) void goto(buildingHref(building.code, view.filter));
		else if (level === 'building') void goto(mapHref(view.filter));
	}

	registerShortcuts(() => level !== 'directory' && [{ keys: [['esc']], label: m.map_keys_up() }]);

	registerShortcuts(
		() => split && level !== 'directory' && [{ keys: [['j'], ['k']], label: m.ui_keys_step() }]
	);

	/** Beside its list, J and K open the next and the previous of its places. */
	function step(delta: 1 | -1) {
		const places = [...(root?.querySelectorAll<HTMLAnchorElement>('.panel a[data-place]') ?? [])];
		const list = places[0]?.closest('.panel');
		const rows = places.filter((place) => place.closest('.panel') === list);
		const now = rows.findIndex((row) => row.getAttribute('aria-current') === 'page');
		const next = rows[now + delta];
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- a row's own address, resolved
		if (now >= 0 && next) void goto(next.href, { replace: true });
	}

	function keydown(event: KeyboardEvent) {
		if (event.defaultPrevented) return;
		const target = event.target;
		if (target instanceof HTMLElement && target.closest('input, textarea, dialog')) return;
		if (event.key === 'Escape') return up();
		if (event.altKey || event.ctrlKey || event.metaKey || !split || level === 'directory') return;
		if (event.key === 'j') step(1);
		else if (event.key === 'k') step(-1);
	}
</script>

<svelte:window onkeydown={keydown} />

{#snippet detailLevel(transition: boolean)}
	{#if buildingParam && !building}
		<div class="missing" data-vt-page={transition ? '' : undefined}>
			<EmptyState title={m.map_building_not_found()} body={m.map_building_not_found_body()}>
				{#snippet action()}
					<Button variant="tonal" href={mapHref(view.filter)}>{m.map_show_all_buildings()}</Button>
				{/snippet}
			</EmptyState>
		</div>
	{:else if building && room}
		{#key `${building.code}/${room}`}
			<RoomDetail {building} code={room} {catalog} {data} first={!split} />
		{/key}
	{:else if building}
		{#key building.code}
			<BuildingDetail {building} {catalog} {data} first={!split} />
		{/key}
	{/if}
{/snippet}

{#snippet directory(transition: boolean)}
	<Directory
		roomsPending={!catalog.data && !catalog.error}
		onfilter={setFilter}
		{transition}
		open={transition ? undefined : building?.code}
	/>
{/snippet}

<div
	class={['view', { compact: compact.current, raised, collapsed, split }]}
	data-map-view
	bind:this={root}
	bind:clientWidth={width}
	bind:clientHeight={height}
	onscroll={scrolled}
	style:--sheet-shown={`${shown}px`}
>
	<span class="probe top" bind:offsetHeight={topInset}></span>
	<span class="probe tab" bind:offsetHeight={tabZone}></span>
	<span class="probe band" bind:offsetHeight={band}></span>
	<span class="probe list" bind:offsetHeight={leastList}></span>

	{#if compact.current}
		<MapSheet
			label={m.map_title()}
			detent={stand}
			{whole}
			{heights}
			visible={shown}
			ondrag={(value) => (drag = value)}
			ondetent={(value) => (detent = value)}
			onhead={(value) => (headHeight = value)}
		>
			{#if level === 'directory'}
				{@render directory(true)}
			{:else}
				{@render detailLevel(true)}
			{/if}
		</MapSheet>
	{:else}
		<div class="panels">
			<div class="stack" bind:offsetWidth={panelWidth} inert={collapsed}>
				{#if split}
					<!-- One level at the left, what was opened from it at the right: buildings and building, building and room. -->
					{#if building && room}
						<MapPanel label={buildingTitle(building)}>
							{#key building.code}
								<BuildingDetail {building} {catalog} {data} open={room} />
							{/key}
						</MapPanel>
					{:else}
						<MapPanel label={m.map_buildings_title()}>{@render directory(false)}</MapPanel>
					{/if}
					{#if level !== 'directory'}
						<MapPanel label={m.map_title()} detail>{@render detailLevel(true)}</MapPanel>
					{:else}
						<span data-vt-page hidden></span>
					{/if}
				{:else}
					<MapPanel label={m.map_title()}>
						{#if level === 'directory'}
							{@render directory(true)}
						{:else}
							{@render detailLevel(true)}
						{/if}
					</MapPanel>
				{/if}
			</div>
			<button
				type="button"
				class="collapse"
				aria-expanded={!collapsed}
				aria-label={collapsed ? m.map_panel_expand() : m.map_panel_collapse()}
				onclick={() => (collapsed = !collapsed)}
			>
				{#if collapsed}
					<IconCaretRight aria-hidden="true" />
				{:else}
					<IconCaretLeft aria-hidden="true" />
				{/if}
			</button>
		</div>
	{/if}
	<MapCanvas
		bind:this={canvas}
		onfail={(value) => (failure = value)}
		buildings={pins}
		selected={building}
		hovered={view.hovered}
		{dimmed}
		framed={view.framed}
		{insets}
		underSheet={compact.current && stand === 'full'}
		onselect={select}
		onhover={hover}
		onbackground={background}
	/>

	<!-- Stays while the panel folds and its levels change: a screen reader says it once. -->
	{#if failure}
		<p class={['failed', { unseen: !noteOnMap }]} role="status" bind:offsetHeight={noteHeight}>
			{failureText}
		</p>
	{/if}

	<div
		class={['corner', { hidden: noCorner, settled: cornerSettled }]}
		style:--corner-gap={`${CORNER_GAP}px`}
		inert={noCorner}
		bind:offsetHeight={cornerHeight}
	>
		{#if !compact.current}
			<div class="zoom">
				<IconButton
					icon={IconPlus}
					label={m.map_zoom_in()}
					variant="tonal"
					tooltipPlacement="left"
					onclick={() => canvas?.zoomIn()}
				/>
				<IconButton
					icon={IconMinus}
					label={m.map_zoom_out()}
					variant="tonal"
					tooltipPlacement="left"
					onclick={() => canvas?.zoomOut()}
				/>
			</div>
		{/if}
		<IconButton
			icon={IconCrosshair}
			label={m.map_recenter()}
			variant="tonal"
			tooltipPlacement="left"
			onclick={() => canvas?.recenter()}
		/>
	</div>
</div>

<style>
	/* The page is the whole viewport (`<Page fill="viewport">`): the map runs under the floating bars. */
	.view {
		/* On the smallest windows with a panel it gives way, down to 316 px, two rooms side by side: the pins need the room. */
		--panel-w: clamp(316px, 100cqi - 260px, clamp(368px, 36cqi + 40px, 420px));
		--detail-w: 420px;
		/* Below the offline band when it shows. */
		--top: max(var(--sp-4), calc(var(--shell-band) + var(--sp-2)));
		position: relative;
		flex: 1;
		min-block-size: 0;
		/* Still scrolled by the browser itself, to a row under the window's foot: `takeScroll`. */
		overflow: hidden;
		container: map / inline-size;
	}

	/* The raised sheet has no such row, but Chrome kept some of that scroll: it stood 50px too high. */
	.view.raised {
		overflow: clip;
	}

	/* Without container units: the window less the rail. From the sidebar's width on it is 368 px anyway. */
	@supports not (width: 1cqi) {
		.view {
			--panel-w: clamp(316px, 100vw - var(--rail-w) - 260px, 368px);
		}
	}

	/* Both panels side by side share what the map leaves them. */
	.split {
		--panel-w: clamp(392px, 24cqi + 70px, 420px);
		--detail-w: clamp(380px, 30cqi + 40px, 420px);
	}

	.probe {
		position: absolute;
		inline-size: 0;
		visibility: hidden;
		pointer-events: none;
	}

	.probe.top {
		block-size: var(--shell-inset-top);
	}

	/* The floating tab bar, its gap to the screen's edge and a breath above it. */
	.probe.tab {
		block-size: calc(var(--shell-inset-bottom) + 8px);
	}

	.probe.band {
		block-size: var(--shell-band);
	}

	/* Three lines: the least of the list to show under the sheet's head. */
	.probe.list {
		block-size: 4.5rem;
	}

	/* Over the top of the map: the camera frames the pins below it. */
	.failed {
		position: absolute;
		inset: calc(max(var(--shell-inset-top), var(--shell-band)) + 12px) 12px auto;
		z-index: 1;
		padding: var(--sp-4);
		border-radius: var(--r-lg);
		background: var(--surface-raised);
		box-shadow: var(--elev-2);
		color: var(--text-muted);
		font: var(--type-ui);
	}

	/* Doubled text on a small phone: as high as it was, it went under the sheet with its last line. */
	:global(html[data-large-text]) .compact .failed {
		padding: var(--sp-3);
		font: var(--type-meta);
	}

	/* Where the folded panel was, beside the button that brings it back. */
	.view:not(.compact) .failed {
		inset: var(--top) auto auto calc(28px + var(--sp-4));
		max-inline-size: min(360px, 100% - 28px - 2 * var(--sp-4));
	}

	/*
	 * The panel's list shows it: here it is only said. It keeps its size, so that the camera knows the room it
	 * takes before the panel has folded, and moves once.
	 */
	.view .failed.unseen {
		clip-path: inset(50%);
	}

	.corner {
		position: absolute;
		inset-block-end: var(--sp-4);
		inset-inline-end: var(--sp-4);
		z-index: 1;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: var(--sp-2);
	}

	.corner.settled {
		transition:
			transform var(--dur-sheet) var(--ease-sheet),
			opacity var(--dur-fast) var(--ease-out);
	}

	.compact .corner {
		inset-block-end: 0;
		inset-inline-end: var(--sp-3);
		transform: translateY(calc(-1 * var(--sheet-shown) - var(--corner-gap)));
	}

	.corner.hidden {
		opacity: 0;
		pointer-events: none;
	}

	.zoom {
		display: grid;
		gap: 1px;
		overflow: hidden;
		border-radius: var(--r-md);
		background: var(--border);
		box-shadow:
			0 0 0 1px
				light-dark(
					color-mix(in oklch, var(--accent) 16%, transparent),
					color-mix(in oklch, var(--accent) 32%, var(--hairline-strong))
				),
			var(--elev-2),
			var(--inner-light);
	}

	.zoom :global(.btn) {
		border-radius: 0;
	}

	.corner > :global(.btn) {
		box-shadow:
			0 0 0 1px
				light-dark(
					color-mix(in oklch, var(--accent) 16%, transparent),
					color-mix(in oklch, var(--accent) 32%, var(--hairline-strong))
				),
			var(--elev-2),
			var(--inner-light);
	}

	.panels {
		position: absolute;
		inset-block: var(--top) var(--sp-4);
		inset-inline-start: var(--sp-4);
		z-index: 2;
		max-block-size: calc(100% - var(--top) - var(--sp-4));
		pointer-events: none;
		transition: transform var(--dur-slow) var(--ease-out);
	}

	.stack {
		display: flex;
		align-items: flex-start;
		gap: var(--sp-3);
		block-size: 100%;
	}

	.stack > :global(*) {
		max-block-size: 100%;
	}

	.collapsed .panels {
		transform: translateX(calc(-100% - var(--sp-4)));
	}

	.collapse {
		position: absolute;
		inset-block-start: var(--sp-6);
		inset-inline-start: 100%;
		display: grid;
		place-items: center;
		inline-size: 28px;
		block-size: 48px;
		border-radius: 0 var(--r-sm) var(--r-sm) 0;
		background: light-dark(var(--surface), var(--surface-raised));
		box-shadow:
			0 0 0 1px light-dark(var(--hairline-strong), var(--border)),
			var(--elev-2),
			var(--inner-light);
		color: light-dark(var(--text-muted), var(--text));
		pointer-events: auto;
		transition:
			background-color var(--dur-fast) var(--ease-out),
			color var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.collapse:hover {
			background: var(--surface-hover);
			color: var(--text);
			transition-duration: 0s;
		}
	}

	.collapse :global(svg) {
		inline-size: min(16px * var(--icon-scale), 22px);
		block-size: min(16px * var(--icon-scale), 22px);
	}

	.missing {
		padding: var(--sp-4);
	}

	/* It is no level: in a low sheet it scrolls by itself, clear of the tab bar. */
	.compact .missing {
		block-size: 100%;
		overflow-y: auto;
		padding-block-end: var(--level-end, var(--sp-4));
	}
</style>
