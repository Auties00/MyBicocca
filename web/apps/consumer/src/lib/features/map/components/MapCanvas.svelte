<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { on } from 'svelte/events';
	import type { JumpToOptions, Map as MapLibreMap } from 'maplibre-gl';
	import { m } from '#lib/paraglide/messages.js';
	import { theme } from '#lib/ui/theme.svelte.ts';
	import type { Basemap } from '../basemap.ts';
	import { campus, type Building } from '../catalog.ts';
	import { clearOfTop, framingRoom, pinDrop, reach } from '../framing.ts';
	import { resolveColors } from '../palette.ts';
	import type { Insets } from '../view.svelte.ts';
	import { spreadHeads } from '../pinShape.ts';
	import { CHOSEN_HEIGHT, PIN_HEIGHT, pinHead } from './BuildingPin.svelte';
	import Pins from './Pins.svelte';
	import { reducedMotion } from '#lib/ui/media.ts';
	import { startFailure, startWithNetwork, type MapFailure } from '../failure.ts';

	interface Props {
		/** The pins, in the order keyboard focus visits them. */
		buildings: readonly Building[];
		selected: Building | undefined;
		hovered: string | undefined;
		dimmed: readonly string[];
		/** What the camera frames while no building is selected; a new set moves it. */
		framed: readonly Building[];
		/** What covers the map's edges (bars, panel, sheet): the camera frames inside. */
		insets: Insets;
		/** The phone's sheet is raised over the map: only strips of its pins still show. */
		underSheet?: boolean;
		onselect: (code: string) => void;
		onhover: (code: string, inside: boolean) => void;
		/** A tap on the map itself, not on a pin. */
		onbackground: () => void;
		/** Why no map shows; undefined once a tile is there. */
		onfail: (failure: MapFailure | undefined) => void;
	}

	let {
		buildings,
		selected,
		hovered,
		dimmed,
		framed,
		insets,
		underSheet = false,
		onselect,
		onhover,
		onbackground,
		onfail
	}: Props = $props();

	let container = $state<HTMLDivElement>();
	let basemap = $state.raw<Basemap>();
	let ready = $state(false);
	/* No tile came: the paper shows through instead of an empty basemap. */
	let blank = $state(false);
	/* MapLibre's own size, which follows the container's a frame late: framing waits for it. */
	let size = $state('');

	/* How long tiles may fail without a single one drawn before the map is given up. */
	const TILE_GRACE_MS = 1500;
	const TILE_TIMEOUT_MS = 12_000;

	/** Where the camera stood on the map a kept page gave up, for the one made as it comes back. */
	let stood: JumpToOptions | undefined;
	/** That map's size, and whether it was given up on its way to what it was to frame. */
	let stoodSize = '';
	let cutOff = false;
	/** That new map, until it is framed: it stands where the old one stood. */
	let returned: MapLibreMap | undefined;

	const sizeOf = (map: MapLibreMap) =>
		`${map.getCanvas().clientWidth}x${map.getCanvas().clientHeight}`;

	/** Makes the map; what it returns takes it down. */
	function open(): () => void {
		let disposed = false;
		let created: Basemap | undefined;
		let giveUp: ReturnType<typeof setTimeout> | undefined;
		/** Whether the app's own files kept the map from starting: worth another try with the network. */
		const start = async (): Promise<boolean> => {
			try {
				const { createBasemap } = await import('../basemap.ts');
				if (disposed || !container) return false;
				created = await createBasemap(container, resolveColors(container), m.map_canvas_label());
				if (disposed) {
					created.map.remove();
					return false;
				}
				const { map } = created;
				if (stood) {
					/* A new map goes only as far as the campus: near its edge the old one stood further out. */
					letReach(map, insets, stood.zoom ?? map.getZoom());
					map.jumpTo(stood);
					letReach(map, insets, map.getZoom());
					returned = map;
					/* The window changed meanwhile: a new map tells no `resize` of it. */
					if (sizeOf(map) !== stoodSize) size = sizeOf(map);
				}
				map.once('load', () => (ready = true));
				/*
				 * A tile that fails (offline) leaves a gap. Only when no tile comes at all
				 * the map says so, over squared paper and the pins; the first tile drawn takes it away.
				 * Glyphs and the sprite fail without a source: labels go missing, nothing more.
				 */
				let drawn = false;
				const fail = (delay: number) => {
					if (drawn || giveUp !== undefined) return;
					giveUp = setTimeout(() => {
						ready = true;
						blank = true;
						onfail('basemap');
					}, delay);
				};
				fail(TILE_TIMEOUT_MS);
				map.on('error', (event) => {
					if ('sourceId' in event && event.sourceId) {
						clearTimeout(giveUp);
						giveUp = undefined;
						fail(TILE_GRACE_MS);
					}
				});
				map.on('data', (event) => {
					if (drawn || event.dataType !== 'source' || !('tile' in event) || !event.tile) return;
					drawn = true;
					blank = false;
					clearTimeout(giveUp);
					onfail(undefined);
				});
				map.on('resize', () => (size = sizeOf(map)));
				/* Zoomed in, what covers the map covers less of the ground: it may go less far. */
				map.on('zoomend', () => letReach(map, insets, map.getZoom()));
				map.on('movestart', (event) => {
					if (event.originalEvent) framing.userMoved = true;
				});
				map.on('click', (event) => {
					const target = event.originalEvent.target;
					if (target instanceof Element && target.closest('.pin')) return;
					onbackground();
				});
				basemap = created;
				return false;
			} catch (error) {
				if (disposed) return false;
				created?.map.remove();
				created = undefined;
				const failure = startFailure(error);
				// What is not the device's is the app's, said with its message, as an error.
				if (failure !== 'device') console.error('The map did not start:', error);
				onfail(failure);
				return failure === 'start';
			}
		};
		const stopWaiting = startWithNetwork(start);
		return () => {
			disposed = true;
			stopWaiting();
			clearTimeout(giveUp);
			created?.map.remove();
		};
	}

	/*
	 * A page left for another site in its tab can be kept whole for Back, the map's WebGL context with
	 * it. Chrome 159 drew the pages after it without a letter once it dropped such a page
	 * (Android, five pages long). So the map is taken down as its page is kept, which gives the context
	 * back, and made anew as the page returns. Not lost and restored in place: Firefox 162 tells a kept
	 * page of the loss only once it is back, and then never restored it.
	 */
	onMount(() => {
		let close: (() => void) | undefined = open();
		const leave = (event: PageTransitionEvent) => {
			if (!event.persisted || !close) return;
			const map = basemap?.map;
			if (map) {
				stood = { center: map.getCenter(), zoom: map.getZoom(), padding: map.getPadding() };
				stoodSize = sizeOf(map);
				/* The app's own flight; one the user makes or stops is over where they left it. */
				cutOff = map.isMoving() && !framing.userMoved;
			}
			basemap = undefined;
			ready = false;
			blank = false;
			close();
			close = undefined;
		};
		const come = () => {
			close ??= open();
		};
		const offs = [on(window, 'pagehide', leave), on(window, 'pageshow', come)];
		return () => {
			for (const off of offs) off();
			close?.();
		};
	});

	/* Pins live in MapLibre's canvas container, so a drag or a wheel that starts on one moves the map. */
	function adopt(map: MapLibreMap): Attachment<HTMLElement> {
		return (node) => {
			map.getCanvasContainer().append(node);
		};
	}

	$effect(() => {
		void theme.resolved;
		void theme.palette;
		if (basemap && container) basemap.recolor(resolveColors(container));
	});

	/** Whether the camera has been placed once: the first framing jumps instead of flying. */
	let placed = false;
	const framing = {
		/** The buildings last framed, by code: a different set moves the camera. */
		codes: undefined as string | undefined,
		/** The covered edges when it was last placed. */
		space: '',
		/** All it was asked to frame when last placed: chosen while there was no map, it is still to be. */
		asked: '',
		/** The city currently framed by the camera: same city flies, a different city jumps. */
		city: undefined as string | undefined,
		/** The camera shows the framed buildings, as last placed: a change of space re-frames them. */
		onFramed: false,
		/** The user panned or zoomed since the camera was last placed: a change of space leaves it. */
		userMoved: false
	};

	function nearestCity(
		center: { lng: number; lat: number },
		list: readonly Building[]
	): string | undefined {
		let best: Building | undefined;
		let bestDist = Infinity;
		for (const entry of list) {
			const dLat = entry.latitude - center.lat;
			const dLng = entry.longitude - center.lng;
			const dist = dLat * dLat + dLng * dLng;
			if (dist < bestDist) {
				bestDist = dist;
				best = entry;
			}
		}
		return best?.city;
	}

	const MIN_FLY_MS = 380;
	const MAX_FLY_MS = 1200;

	function flyDuration(map: MapLibreMap, to: { lng: number; lat: number }, toZoom: number): number {
		const from = map.getCenter();
		const midLat = ((from.lat + to.lat) / 2) * (Math.PI / 180);
		const dx = (to.lng - from.lng) * 111_320 * Math.cos(midLat);
		const dy = (to.lat - from.lat) * 111_320;
		const meters = Math.hypot(dx, dy);
		const dz = Math.abs(toZoom - map.getZoom());
		return Math.round(Math.min(MAX_FLY_MS, MIN_FLY_MS + Math.sqrt(meters) * 28 + dz * 180));
	}

	/** Where the pins are framed: undefined while the edges cover all of the map, mid-resize. */
	function roomIn(map: MapLibreMap, padding: Insets) {
		const { clientWidth: width, clientHeight: height } = map.getCanvas();
		return framingRoom({ width, height }, padding, PIN_HEIGHT);
	}

	/** Lets the camera go as far as framing needs, from where it is to `zoom`. */
	function letReach(map: MapLibreMap, padding: Insets, zoom: number) {
		const covered = roomIn(map, padding) ?? padding;
		map.setMaxBounds(reach(campus.bounds, covered, Math.min(map.getZoom(), zoom)));
	}

	function frameSelected(map: MapLibreMap, building: Building, padding: Insets, animate: boolean) {
		const zoom = Math.max(map.getZoom(), 17);
		const target = {
			center: [building.longitude, building.latitude] as [number, number],
			zoom,
			padding,
			offset: [0, pinDrop(map.getCanvas().clientHeight, padding, CHOSEN_HEIGHT)] as [number, number]
		};
		letReach(map, padding, zoom);
		if (animate) {
			const duration = flyDuration(map, { lng: building.longitude, lat: building.latitude }, zoom);
			map.flyTo({ ...target, duration, essential: true });
		} else {
			/* Not `jumpTo`, which leaves out the offset: the pin would stand 20 px off where a flight ends. */
			map.easeTo({ ...target, duration: 0, essential: true });
		}
	}

	/** The upper edge of each pin's head, those that would cover each other spread apart. */
	function headTops(points: { x: number; y: number }[]): number[] {
		const heads = points.map(({ x, y }) => pinHead(x, y, false));
		return spreadHeads(heads).map(({ dy }, i) => heads[i].y + dy - heads[i].r);
	}

	function frameAll(
		map: MapLibreMap,
		list: readonly Building[],
		padding: Insets,
		animate: boolean
	) {
		const room = roomIn(map, padding);
		if (list.length === 0 || !room) return;
		const longitudes = list.map((entry) => entry.longitude);
		const latitudes = list.map((entry) => entry.latitude);
		const cameraFor = (down: number) =>
			map.cameraForBounds(
				[
					[Math.min(...longitudes), Math.min(...latitudes)],
					[Math.max(...longitudes), Math.max(...latitudes)]
				],
				{ padding: room, absolutePadding: true, maxZoom: 17, offset: [0, down] }
			);
		const middle = cameraFor(0);
		if (!middle) return;
		const { clientWidth: width, clientHeight: height } = map.getCanvas();
		const zoom = middle.zoom ?? map.getZoom();
		const down = clearOfTop(list, zoom, { width, height }, padding, room, headTops);
		const camera = (down && cameraFor(down)) || middle;
		letReach(map, padding, camera.zoom ?? map.getZoom());
		if (animate) {
			const c = camera.center;
			const to = Array.isArray(c)
				? { lng: c[0], lat: c[1] }
				: c && 'lng' in c
					? { lng: c.lng, lat: c.lat }
					: c && 'lon' in c
						? { lng: c.lon, lat: c.lat }
						: map.getCenter();
			const duration = flyDuration(map, to, camera.zoom ?? map.getZoom());
			map.flyTo({ ...camera, duration, essential: true });
		} else {
			map.jumpTo(camera);
		}
	}

	$effect(() => {
		const map = basemap?.map;
		const building = selected;
		const padding = { ...insets };
		const list = framed;
		const codes = list.map((entry) => entry.code).join(',');
		const space = [padding.top, padding.right, padding.bottom, padding.left, size].join(',');
		const asked = [building?.code, codes, space].join(' ');
		if (!map) return;
		untrack(() => {
			const remade = map === returned;
			returned = undefined;
			const unfinished = remade && cutOff;
			if (remade && !unfinished && asked === framing.asked) return;
			framing.asked = asked;
			const currentCity = framing.userMoved
				? nearestCity(map.getCenter(), buildings)
				: framing.city;
			const canAnimate = placed && !remade && !reducedMotion.current;
			if (!placed && building) framing.codes = codes;
			placed = true;
			const moved = space !== framing.space;
			framing.space = space;
			if (building) {
				const sameCity = !currentCity || currentCity === building.city;
				frameSelected(map, building, padding, canAnimate && sameCity);
				framing.city = building.city;
				framing.onFramed = false;
			} else if (
				codes !== framing.codes ||
				((moved || unfinished) && framing.onFramed && !framing.userMoved)
			) {
				const targetCity = list[0]?.city;
				const sameCity = !currentCity || !targetCity || currentCity === targetCity;
				framing.codes = codes;
				frameAll(map, list, padding, canAnimate && sameCity);
				framing.city = targetCity;
				framing.onFramed = true;
			} else return;
			framing.userMoved = false;
		});
	});

	export function zoomIn() {
		framing.userMoved = true;
		basemap?.map.zoomIn();
	}

	export function zoomOut() {
		framing.userMoved = true;
		basemap?.map.zoomOut();
	}

	/** Frames the selection again, or the buildings shown when there is none. */
	export function recenter() {
		const map = basemap?.map;
		if (!map) return;
		const currentCity = framing.userMoved ? nearestCity(map.getCenter(), buildings) : framing.city;
		const targetCity = selected ? selected.city : framed[0]?.city;
		const sameCity = !currentCity || !targetCity || currentCity === targetCity;
		const animate = !reducedMotion.current && sameCity;
		if (selected) frameSelected(map, selected, { ...insets }, animate);
		else frameAll(map, framed, { ...insets }, animate);
		framing.city = targetCity;
		framing.onFramed = !selected;
		framing.userMoved = false;
	}
</script>

<div class={['canvas', { ready, blank }]} bind:this={container}>
	{#if basemap}
		<!-- Under the raised sheet a finger beside it met the tip of a pin, a few pixels high. -->
		<div class="pin-layer" inert={underSheet} {@attach adopt(basemap.map)}>
			<Pins
				map={basemap.map}
				{buildings}
				selected={selected?.code}
				{hovered}
				{dimmed}
				{insets}
				{onselect}
				{onhover}
			/>
		</div>
	{/if}
</div>

<style>
	/* Squared paper under the map, seen while it loads or when it can't be drawn. A long press is the map's
	   own, as in MapLibre's style sheet, which is not loaded: iOS opens no menu over it. */
	.canvas {
		-webkit-touch-callout: none;
		--grid-line: color-mix(in oklch, var(--border) 50%, transparent);
		position: absolute;
		inset: 0;
		z-index: 0;
		background:
			linear-gradient(var(--grid-line) 1px, transparent 1px) 0 0 / 40px 40px,
			linear-gradient(90deg, var(--grid-line) 1px, transparent 1px) 0 0 / 40px 40px,
			var(--bg);
	}

	.canvas :global(.maplibregl-canvas),
	.pin-layer {
		opacity: 0;
		transition: opacity var(--dur-slow) var(--ease-out);
	}

	.ready :global(.maplibregl-canvas),
	.ready .pin-layer {
		opacity: 1;
	}

	.blank :global(.maplibregl-canvas) {
		opacity: 0;
	}

	.canvas :global(.maplibregl-canvas:focus-visible) {
		outline: 2px solid var(--focus);
		outline-offset: -2px;
	}

	.pin-layer {
		position: absolute;
		inset: 0;
		overflow: hidden;
		pointer-events: none;
	}
</style>
