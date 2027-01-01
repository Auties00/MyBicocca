<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	/* eslint-disable svelte/prefer-svelte-reactivity -- built anew on each run, never changed in place */
	import type { Edit, Item } from '@mybicocca/lab-server/protocol';
	import { onMount, untrack } from 'svelte';
	import { springAt } from '#lib/ui/spring.ts';
	import { still } from '#lib/ui/still.ts';
	import { hueOf, initials } from '#lib/ui/avatar.ts';
	import { demoLab } from './demo.ts';
	import {
		draw,
		gridImage,
		pathsOf,
		readPalette,
		WRITING,
		type Palette,
		type Pen,
		type Scene
	} from './draw.ts';
	import type { Fields } from './edits.ts';
	import {
		boxOf,
		cm,
		distance,
		drawnBoxes,
		flat,
		lengthOf,
		near,
		onSegment,
		pointsOf,
		snap,
		type Snap
	} from './geometry.ts';
	import { cornerAt, hit, type Clickable } from './hit.ts';
	import { lateUnsaved } from './unsaved.svelte.ts';
	import type { Flights } from './beacon/flight.svelte.ts';
	import { beaconModel } from './beacon/model.svelte.ts';
	import { deletion, doubledBeacons, freeName } from './items.ts';
	import { openedBy } from './others.ts';
	import { pictures } from './pictures.svelte.ts';
	import type { Lab } from './lab.ts';
	import MapControls from './MapControls.svelte';
	import Self from './MapView.svelte';
	import {
		facesWidth,
		markSize,
		CHOSEN_MARK,
		MARKS,
		placeNames,
		spacingOf,
		Sprites,
		TAG,
		type FaceLook,
		type Named
	} from './marks.ts';
	import {
		extent,
		framing,
		fromScreen,
		inView,
		keptInView,
		reveal,
		stack,
		stripAt,
		toDrawing,
		toPlan,
		toScreen,
		zoomed,
		type Camera,
		type Margin,
		type Point,
		type Strip
	} from './stack.ts';

	interface Props {
		lab: Lab;
		/** The floor to look at first, rather than the whole building. */
		floor?: string;
		/** How much of the map's right side something else lies over, in pixels. */
		cover?: number;
		/** Told where a beacon's mark is, so that it can fly from there. */
		flights?: Flights;
	}

	let { lab, floor, cover = 0, flights }: Props = $props();

	const { venue, editor, walkable, readonly } = $derived(lab);

	/** Pixels around an item that still count as on it. */
	const REACH = 11;
	const SNAP = 10;
	const WIDE = { left: 104, right: 24, top: 28, bottom: 76 };
	const NARROW = { left: 32, right: 12, top: 76, bottom: 76 };
	/** Pixels per metre from which checkpoints and rooms are named, if there is room. */
	const NAMED = { checkpoint: 6, room: 14 };

	let host = $state<HTMLElement>();
	let canvas = $state<HTMLCanvasElement>();
	let palette = $state.raw<Palette>();
	let size = $state.raw({ width: 0, height: 0 });
	let ratio = $state(1);
	const narrow = $derived(size.width <= 800);
	/** Room for the controls that lie over the map. */
	const margin: Margin = $derived(narrow ? NARROW : { ...WIDE, right: WIDE.right + cover });
	const middle = $derived({
		x: (size.width - (narrow ? 0 : cover)) / 2,
		y: size.height / 2
	});
	let camera = $state.raw<Camera | null>(null);
	let pointer = $state.raw<Point | null>(null);
	let hover = $state<string | null>(null);
	let pen = $state.raw<Pen | null>(null);
	let box = $state.raw<[Point, Point] | null>(null);
	let draft = $state.raw<ReadonlyMap<string, Fields>>(new Map());
	let pulse = $state.raw<{ key: string; colour: string; t: number } | null>(null);
	let spaceDown = $state(false);
	let panning = $state(false);
	/** Clicking the map focuses it for the keyboard, but the focus ring is for those who tab to it. */
	let clicked = $state(false);

	type Gesture =
		| { type: 'pan'; camera: Camera }
		| { type: 'move'; strip: Strip }
		| { type: 'corner'; key: string; corner: number; strip: Strip }
		| { type: 'box' };

	let gesture: Gesture | null = null;
	let from: Point = { x: 0, y: 0 };
	let moved = false;
	const fingers = new Map<number, Point>();
	let pinch: { camera: Camera; middle: Point; spread: number } | null = null;

	const strips = $derived(stack(venue.items.floor.values(), drawnBoxes(venue.items.line.values())));
	const paths = $derived(pathsOf(strips, venue.items.line.values()));
	const doubled = $derived(doubledBeacons(venue.items.beacon.values()));
	const doubles = $derived(new Map([...doubled].map(([id, same]) => [id, same.map((b) => b.id)])));
	const unsaved = lateUnsaved(() => venue);
	const waiting = $derived(new Set(unsaved().keys()));
	const beacons = $derived(
		[...venue.items.beacon.values()].filter((b) => b.fields.x != null && b.fields.y != null)
	);
	const checkpoints = $derived([...venue.items.checkpoint.values()]);
	const rooms = $derived([...venue.items.room.values()]);
	const areas = $derived(
		[...venue.items.area.values()].sort((a, b) => a.fields.order - b.fields.order)
	);
	const lines = $derived([...venue.items.line.values()]);
	const floors = $derived.by(() => {
		const on = <T extends { fields: { floor?: string | null } }>(items: readonly T[], id: string) =>
			items.filter((i) => i.fields.floor === id);
		return new Map<string, Clickable>(
			strips.map(({ floor }) => [
				floor,
				{
					beacons: on(beacons, floor),
					checkpoints: on(checkpoints, floor),
					rooms: on(rooms, floor),
					areas: on(areas, floor),
					lines: on(lines, floor)
				}
			])
		);
	});

	const others = $derived(openedBy(venue, lab.me.id));
	/** Their faces, ready to be drawn. */
	const open = $derived.by(() => {
		const out = new Map<string, FaceLook[]>();
		if (!palette) return out;
		for (const [key, people] of others)
			out.set(
				key,
				people.map(({ id }) => {
					const sha = venue.profiles.get(id)?.picture;
					return {
						id,
						initials: initials(venue.nameOf(id)),
						colour: palette!.faces.get(hueOf(id))!,
						picture: sha ? pictures.get(lab.account.pictureUrl(sha)) : undefined
					};
				})
			);
		return out;
	});

	const sprites = $derived.by(() => {
		void beaconModel.version;
		return palette && new Sprites(palette, ratio);
	});

	const spacing = $derived(spacingOf(beacons));
	const mark = $derived(camera ? markSize(spacing, camera.scale) : MARKS.whole);
	const nameRooms = $derived(!!camera && camera.scale >= NAMED.room);
	const nameCheckpoints = $derived(!!camera && camera.scale >= NAMED.checkpoint);

	/** What could be named now, the most important first. */
	const named = $derived.by((): Named[] => {
		if (!sprites) return [];
		const stripOf = new Map(strips.map((s) => [s.floor, s]));
		const { layers } = editor;
		const one = (
			key: string,
			floor: string | null | undefined,
			at: Point,
			text: string,
			reach: number,
			{ weight, size }: { weight: number; size: number }
		): Named[] => {
			const strip = floor ? stripOf.get(floor) : undefined;
			if (!strip) return [];
			const faces = mark === MARKS.dot ? 0 : (others.get(key)?.length ?? 0);
			// A room has no mark: the faces go on its name's left, so it needs room for them.
			const beside = reach || !faces ? 0 : 2 * facesWidth(faces);
			const width = sprites.width(text, weight, size) + beside;
			return [{ key, at: toDrawing(strip, at), text, width, height: size + 2, reach, faces }];
		};
		const beaconName = ({ id, fields: f }: Item<'beacon'>) =>
			one(`beacon ${id}`, f.floor, { x: f.x!, y: f.y! }, f.label, mark / 2, WRITING.beacon).map(
				(n) => ({ ...n, flagged: doubled.has(id) })
			);
		const beaconCode = ({ id, fields: { floor, x, y, code } }: Item<'beacon'>): Named[] => {
			const strip = floor && code ? stripOf.get(floor) : undefined;
			if (!strip || !code) return [];
			const at = toDrawing(strip, { x: x!, y: y! });
			const [width, height] = [sprites.tagWidth(code), TAG.height];
			return [{ key: `code ${id}`, at, text: code, width, height, reach: mark / 2, above: true }];
		};
		return [
			...(layers.beacons ? beacons.flatMap(beaconName) : []),
			...(layers.checkpoints
				? checkpoints.flatMap(({ id, fields: f }) =>
						one(`checkpoint ${id}`, f.floor, f, f.name, 8, WRITING.checkpoint)
					)
				: []),
			...(layers.rooms && nameRooms
				? rooms.flatMap(({ id, fields: f }) =>
						f.number || editor.tool === 'room'
							? one(`room ${id}`, f.floor, f, f.number || f.use || 'room', 0, WRITING.room)
							: []
					)
				: []),
			...(layers.beacons ? beacons.flatMap(beaconCode) : [])
		];
	});

	/** Names are placed anew at every quarter doubling, so they don't jump about while zooming. */
	const step = $derived(camera ? Math.floor(4 * Math.log2(camera.scale)) : 0);
	const names = $derived.by(() => {
		const placed = placeNames(named, 2 ** (step / 4));
		for (const key of placed.keys())
			if (
				(mark === MARKS.dot && /^(beacon|code) /.test(key)) ||
				(!nameCheckpoints && key.startsWith('checkpoint '))
			)
				placed.delete(key);
		return placed;
	});

	const images = new WeakMap<object, { palette: Palette; image: HTMLCanvasElement }>();
	const grids = $derived.by(() => {
		const out = new Map<string, HTMLCanvasElement>();
		if (!editor.layers.walkable || !palette) return out;
		for (const [floor, grid] of walkable.shown) {
			let made = images.get(grid);
			if (made?.palette !== palette)
				images.set(grid, (made = { palette, image: gridImage(grid, palette) }));
			out.set(floor, made.image);
		}
		return out;
	});

	const routeId = $derived(
		editor.routing ??
			[...editor.selection].find((k) => k.startsWith('route '))?.slice('route '.length)
	);

	/** The chosen beacon springs up from the size of the others. */
	let grown = $state(1);
	let springing = 0;
	const sprung = $derived.by(() => {
		const [only, more] = editor.selection;
		return !more && only?.startsWith('beacon ') ? only : null;
	});
	$effect(() => {
		if (!sprung || still()) return;
		const from = untrack(() => mark) / CHOSEN_MARK;
		const at = springAt(0.5, 420);
		const began = performance.now();
		const step = (now: number) => {
			const t = Math.max(0, now - began) / 1000;
			grown = t < 0.5 ? from + (1 - from) * at(t) : 1;
			if (t < 0.5) springing = requestAnimationFrame(step);
		};
		grown = from;
		springing = requestAnimationFrame(step);
		return () => {
			cancelAnimationFrame(springing);
			grown = 1;
		};
	});

	const scene: Scene | null = $derived(
		camera && {
			camera,
			...size,
			strips,
			paths,
			grids,
			gridOrigins: walkable.shown,
			beacons,
			checkpoints,
			rooms,
			areas,
			lineOf: (id) => venue.get('line', id),
			route: routeId === undefined ? undefined : venue.get('route', routeId),
			checkpointOf: (id) => venue.get('checkpoint', id),
			beaconOf: (id) => venue.get('beacon', id),
			doubled: doubles,
			mark,
			names,
			waiting,
			open,
			pulse,
			find: (key) => venue.find(key),
			left: margin.left,
			draft,
			layers: { ...editor.layers },
			selection: editor.selection,
			grown,
			tool: editor.tool,
			hover,
			pen,
			box
		}
	);

	/**
	 * What the next frame draws, if anything. A frame that is already asked for is never taken back, and
	 * one more follows each: an animation changes the scene at the start of a frame, which would put the
	 * drawing off until it ends.
	 */
	let next: {
		context: CanvasRenderingContext2D;
		now: Scene;
		colours: Palette;
		made: Sprites;
	} | null;
	let asked = 0;

	function paint(): void {
		asked = 0;
		if (!next) return;
		const { context, now, colours, made } = next;
		next = null;
		asked = requestAnimationFrame(paint);
		// Dragged to a screen with another density.
		if (ratio !== devicePixelRatio) ratio = devicePixelRatio;
		const [w, h] = [now.width, now.height].map((v) => Math.round(v * ratio));
		if (context.canvas.width !== w) context.canvas.width = w;
		if (context.canvas.height !== h) context.canvas.height = h;
		draw(context, now, colours, made);
	}

	$effect(() => {
		const [context, now, colours, made] = [canvas?.getContext('2d'), scene, palette, sprites];
		if (!context || !now || !colours || !made || !now.width) return;
		next = { context, now, colours, made };
		asked ||= requestAnimationFrame(paint);
	});

	$effect(() => () => cancelAnimationFrame(asked));

	/** Draws the marks and names of closer views ahead, so that the first zoom doesn't stop for them. */
	$effect(() => {
		const [made, colours, all] = [sprites, palette, beacons];
		if (!made || !colours || beaconModel.kind === 'loading') return;
		const jobs = [
			...[MARKS.small, MARKS.whole].flatMap((px) =>
				all.slice(0, 20).map(
					({ id }) =>
						() =>
							void made.beacon(id, px, 'rest', false)
				)
			),
			...all.map(({ fields }) => () => {
				const colour = fields.status === 'mounted' ? colours.text : colours.muted;
				made.text(fields.label, { ...WRITING.beacon, colour, ground: colours.paper });
				if (fields.code) made.tag(fields.code, false);
			})
		];
		const work = () => {
			const until = performance.now() + 4;
			while (jobs.length > 0 && performance.now() < until) jobs.shift()!();
			if (jobs.length > 0) timer = setTimeout(work, 20);
		};
		let timer = setTimeout(work, 400);
		return () => clearTimeout(timer);
	});

	onMount(() => {
		const read = () => (palette = readPalette(host!));
		read();
		beaconModel.load();
		// Text on a canvas doesn't wait for its font, or ask for it.
		void Promise.all([500, 700].map((w) => document.fonts.load(`${w} 12px 'Lab Roboto'`))).then(
			read,
			() => undefined
		);
		const resize = new ResizeObserver(([entry]) => {
			ratio = devicePixelRatio;
			const { width, height } = entry.contentRect;
			size = { width, height };
		});
		resize.observe(host!);
		return () => resize.disconnect();
	});

	/** Whether the person has looked elsewhere than at the whole building. */
	let looked = false;
	let flight = 0;
	/** Where the running flight ends. */
	let heading: Camera | null = null;
	/** The item it flies to, if it is for one. */
	let aimed = '';

	$effect(() => {
		if (looked || strips.length === 0 || size.width === 0) return;
		const first = strips.filter((s) => s.floor === floor);
		camera = framing(extent(first.length > 0 ? first : strips), size, margin);
	});

	let framed: { size: typeof size; margin: Margin; middle: Point } | null = null;

	/** When the window changes, what was in the middle stays there and a chosen item stays in view. */
	$effect(() => {
		const now = { size, margin, middle };
		untrack(() => {
			const before = framed;
			framed = now;
			if (!before?.size.width || !now.size.width || !looked || !camera) return;
			// On a phone, opening an item also gives the map more room.
			if (heading && aimed) {
				halt();
				flyTo(spotsOf(aimed), aimed);
				return;
			}
			land();
			const seen = [...editor.selection].flatMap(spotsOf).flatMap(onDrawing);
			const kept =
				seen.length === 1 && inView(camera, seen[0], before.size, before.margin) ? seen[0] : null;
			camera = {
				...camera,
				x: camera.x + middle.x - before.middle.x,
				y: camera.y + middle.y - before.middle.y
			};
			if (kept) camera = keptInView(camera, kept, size, margin);
		});
	});

	$effect(() => {
		if (!flights) return;
		flights.markOf = (id) => {
			const f = venue.get('beacon', id)?.fields;
			const strip = strips.find((s) => s.floor === f?.floor);
			if (!strip || !camera || !canvas || !editor.layers.beacons || f?.x == null || f.y == null)
				return null;
			const p = toScreen(camera, toDrawing(strip, { x: f.x, y: f.y }));
			const { left, top } = canvas.getBoundingClientRect();
			const right = size.width - (narrow ? 0 : cover);
			if (p.x < 0 || p.y < 0 || p.x > right || p.y > size.height) return null;
			return { x: left + p.x, y: top + p.y, size: mark, clip: [top, top + size.height] };
		};
		return () => (flights.markOf = null);
	});

	function halt(): void {
		cancelAnimationFrame(flight);
		heading = null;
	}

	/** Ends a running flight where it was going. */
	function land(): void {
		if (heading) camera = heading;
		halt();
	}

	function fly(to: Camera): void {
		halt();
		aimed = '';
		looked = true;
		const start = camera;
		if (!start || matchMedia('(prefers-reduced-motion: reduce)').matches) {
			camera = to;
			return;
		}
		heading = to;
		const began = performance.now();
		const step = (now: number) => {
			const t = Math.min((now - began) / 220, 1);
			const k = 1 - (1 - t) ** 4;
			const mix = (a: number, b: number) => a + (b - a) * k;
			camera = {
				scale: mix(start.scale, to.scale),
				x: mix(start.x, to.x),
				y: mix(start.y, to.y)
			};
			if (t < 1) flight = requestAnimationFrame(step);
			else heading = null;
		};
		flight = requestAnimationFrame(step);
	}

	function showFloor(floor: string | null): void {
		const strip = strips.find((s) => s.floor === floor);
		fly(framing(extent(strip ? [strip] : strips), size, margin));
	}

	function spotsOf(key: string): { floor: string; points: Point[] }[] {
		const item = venue.find(key);
		switch (item?.kind) {
			case 'line':
			case 'area':
				return [{ floor: item.fields.floor, points: pointsOf(item.fields.points) }];
			case 'checkpoint':
			case 'room':
				return [{ floor: item.fields.floor, points: [item.fields] }];
			case 'beacon': {
				const { floor, x, y } = item.fields;
				return floor && x != null && y != null ? [{ floor, points: [{ x, y }] }] : [];
			}
			case 'route':
				return item.fields.checkpoints.flatMap((id) => spotsOf(`checkpoint ${id}`));
			default:
				return [];
		}
	}

	function onDrawing({ floor, points }: { floor: string; points: Point[] }): Point[] {
		const strip = strips.find((s) => s.floor === floor);
		return strip ? points.map((p) => toDrawing(strip, p)) : [];
	}

	/** Whether items of this kind are more than dots or nameless now. */
	function readable(key: string): boolean {
		if (key.startsWith('beacon ')) return mark !== MARKS.dot;
		return key.startsWith('room ') ? nameRooms : nameCheckpoints;
	}

	/** Brings an item, or a spot, into view. False if it isn't on the map. */
	function flyTo(places: { floor: string; points: Point[] }[], key = ''): boolean {
		const spots = places.flatMap(onDrawing);
		if (spots.length === 0 || !camera) return false;
		const box = boxOf(spots.flatMap((p) => [p.x, p.y]));
		const to = reveal(heading ?? camera, box, size, margin, readable(key));
		if (to) {
			fly(to);
			aimed = key;
		}
		return true;
	}

	$effect(() => {
		const wanted = editor.shown;
		if (!wanted || !camera || !palette) return;
		editor.shown = null;
		// The map may not have to move, so an item that was open already says where it is.
		if (flyTo(spotsOf(wanted.key), wanted.key) && wanted.again)
			pointOut(wanted.key, palette.selected);
	});

	let pulsing = 0;
	const PULSE_MS = 1800;

	/** Rings around an item for a moment, in the colour of whoever has it open. */
	function pointOut(key: string, colour: string): void {
		cancelAnimationFrame(pulsing);
		const calm = still();
		const began = performance.now();
		const step = (now: number) => {
			const t = Math.max(now - began, 0) / PULSE_MS;
			pulse = t < 1 ? { key, colour, t: calm ? 0.2 : t } : null;
			if (pulse) pulsing = requestAnimationFrame(step);
		};
		pulsing = requestAnimationFrame(step);
	}

	$effect(() => {
		const to = editor.visited;
		if (!to || !camera || !palette) return;
		editor.visited = null;
		const { floor, x, y, item } = to.at;
		// What they have open may be far from the middle of what they see.
		if (item && flyTo(spotsOf(item), item)) pointOut(item, palette.faces.get(hueOf(to.who))!);
		else flyTo([{ floor, points: [{ x, y }] }]);
	});

	/** Where the others see me: the middle of what I see, and the last item I chose. */
	const spot = $derived.by(() => {
		const seen = camera && planAt(middle);
		if (!seen) return null;
		const [x0, y0, x1, y1] = seen.strip.bounds;
		const within = (v: number, low: number, high: number) =>
			Math.round(10 * Math.min(Math.max(v, low), high)) / 10;
		return {
			floor: seen.strip.floor,
			x: within(seen.x, x0, x1),
			y: within(seen.y, y0, y1),
			item: [...editor.selection].at(-1) ?? null
		};
	});

	const SETTLED_MS = 150;

	$effect(() => {
		const [to, now] = [venue, spot];
		const timer = setTimeout(() => to.moveTo(now), SETTLED_MS);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		const from = venue;
		return () => {
			cancelAnimationFrame(pulsing);
			from.moveTo(null);
		};
	});

	const at = (event: { clientX: number; clientY: number }): Point => {
		const { left, top } = canvas!.getBoundingClientRect();
		return { x: event.clientX - left, y: event.clientY - top };
	};

	/** The floor under a spot on screen, and where on its plan that is. */
	function planAt(p: Point, on?: Strip): (Point & { strip: Strip }) | null {
		if (!camera) return null;
		const spot = fromScreen(camera, p);
		const strip = on ?? stripAt(strips, spot.y);
		return strip ? { ...toPlan(strip, spot), strip } : null;
	}

	const here = $derived(pointer && planAt(pointer));
	const ONLY_CHECKPOINTS = {
		walls: false,
		openings: false,
		stairs: false,
		rooms: false,
		beacons: false,
		checkpoints: true,
		walkable: false
	};
	const drawing = $derived(editor.tool === 'line' || editor.tool === 'area');

	function itemAt(p: Point): string | null {
		const spot = planAt(p);
		if (!spot || !camera) return null;
		return hit(
			spot,
			floors.get(spot.strip.floor)!,
			editor.routing ? ONLY_CHECKPOINTS : editor.layers,
			REACH / camera.scale,
			nameRooms ? REACH / camera.scale : 0,
			Math.max(REACH, mark * 0.45) / camera.scale
		);
	}

	const only = $derived(
		editor.selection.size === 1 ? venue.find([...editor.selection][0]) : undefined
	);

	function selectedCorner(p: Point) {
		if (readonly || (only?.kind !== 'line' && only?.kind !== 'area')) return null;
		const strip = strips.find((s) => s.floor === only.fields.floor);
		const spot = strip && planAt(p, strip);
		if (!spot) return null;
		const corner = cornerAt(spot, only.fields.points, REACH / camera!.scale);
		return corner === null ? null : { key: `${only.kind} ${only.id}`, corner, strip };
	}

	function snapped(p: Point, strip: Strip, free: boolean, previous?: Point, own?: string): Snap {
		const reach = SNAP / camera!.scale;
		if (free) return { ...p, kind: null };
		const points = floors
			.get(strip.floor)!
			.lines.filter((l) => editor.layers[l.fields.layer] && `line ${l.id}` !== own)
			.map((l) => l.fields.points);
		const mine = pen?.floor === strip.floor ? [flat(pen.points)] : [];
		return snap(p, [...near(p, points, reach), ...mine], reach, previous);
	}

	function pointerdown(event: PointerEvent) {
		if (event.button > 1) return;
		canvas!.setPointerCapture(event.pointerId);
		clicked = true;
		canvas!.focus({ preventScroll: true });
		halt();
		const p = at(event);
		fingers.set(event.pointerId, p);
		if (fingers.size === 2) {
			const [a, b] = [...fingers.values()];
			gesture = null;
			draft = new Map();
			box = null;
			pinch = {
				camera: camera!,
				middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
				spread: distance(a, b)
			};
			return;
		}
		from = p;
		moved = false;
		const pan: Gesture = { type: 'pan', camera: camera! };
		if (event.button === 1 || spaceDown || editor.tool !== 'select') {
			gesture = pan;
			return;
		}
		const corner = selectedCorner(p);
		const under = itemAt(p);
		const strip = planAt(p)?.strip;
		if (corner) gesture = { type: 'corner', ...corner };
		else if (under && strip && !readonly && !event.shiftKey && editor.selection.has(under))
			gesture = { type: 'move', strip };
		else if (event.shiftKey && !under) gesture = { type: 'box' };
		else gesture = pan;
	}

	function pointermove(event: PointerEvent) {
		const p = at(event);
		if (fingers.has(event.pointerId)) fingers.set(event.pointerId, p);
		if (pinch) {
			const [a, b] = [...fingers.values()];
			const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
			looked = true;
			const next = zoomed(pinch.camera, pinch.middle, distance(a, b) / Math.max(pinch.spread, 1));
			camera = {
				...next,
				x: next.x + middle.x - pinch.middle.x,
				y: next.y + middle.y - pinch.middle.y
			};
			return;
		}
		pointer = p;
		if (gesture && !moved && distance(p, from) > (event.pointerType === 'touch' ? 10 : 4))
			moved = true;
		if (gesture && moved) drag(p, event.altKey);
		else if (!gesture) {
			hover = editor.tool === 'select' ? itemAt(p) : null;
			aim(p, event.altKey);
		}
		panning = moved && gesture?.type === 'pan';
	}

	function drag(p: Point, free: boolean): void {
		if (!gesture || !camera) return;
		if (gesture.type === 'pan') {
			looked = true;
			camera = {
				...gesture.camera,
				x: gesture.camera.x + p.x - from.x,
				y: gesture.camera.y + p.y - from.y
			};
		} else if (gesture.type === 'box') {
			box = [from, p];
		} else if (gesture.type === 'corner') {
			const item = venue.find(gesture.key) as Item<'line'> | Item<'area'> | undefined;
			if (!item) return;
			const to = snapped(planAt(p, gesture.strip)!, gesture.strip, free, undefined, gesture.key);
			const points = [...item.fields.points];
			points[2 * gesture.corner] = cm(to.x);
			points[2 * gesture.corner + 1] = cm(to.y);
			draft = new Map([[gesture.key, { points }]]);
		} else {
			const dx = (p.x - from.x) / camera.scale;
			const dy = -(p.y - from.y) / camera.scale;
			draft = shifted(dx, dy);
		}
	}

	function shifted(dx: number, dy: number): Map<string, Fields> {
		const out = new Map<string, Fields>();
		for (const key of editor.selection) {
			const item = venue.find(key);
			if (item?.kind === 'line' || item?.kind === 'area') {
				const points = item.fields.points.map((v, i) => cm(v + (i % 2 ? dy : dx)));
				out.set(key, { points });
			} else if (item?.kind === 'beacon' || item?.kind === 'checkpoint' || item?.kind === 'room') {
				const { x, y } = item.fields;
				if (x != null && y != null) out.set(key, { x: cm(x + dx), y: cm(y + dy) });
			}
		}
		return out;
	}

	function keep(changes: ReadonlyMap<string, Fields>): void {
		venue.edit(
			[...changes].map(([key, fields]): Edit => {
				const { kind, id } = venue.find(key)!;
				return { op: 'set', kind, id, fields };
			})
		);
	}

	function pointerup(event: PointerEvent) {
		fingers.delete(event.pointerId);
		if (pinch) {
			if (fingers.size === 0) pinch = null;
			return;
		}
		const done = gesture;
		gesture = null;
		panning = false;
		if (!done) return;
		if (!moved) {
			if (event.button === 0) click(at(event), event);
		} else if (done.type === 'box') {
			selectBox();
		} else if (done.type !== 'pan') {
			keep(draft);
		}
		draft = new Map();
		box = null;
	}

	function cancel() {
		gesture = null;
		pinch = null;
		panning = false;
		fingers.clear();
		draft = new Map();
		box = null;
	}

	function selectBox(): void {
		if (!box) return;
		const [a, b] = box.map((p) => fromScreen(camera!, p));
		const [x0, x1, y0, y1] = [
			Math.min(a.x, b.x),
			Math.max(a.x, b.x),
			Math.min(a.y, b.y),
			Math.max(a.y, b.y)
		];
		const within = (strip: Strip, points: Point[]) =>
			points.every((p) => {
				const d = toDrawing(strip, p);
				return d.x >= x0 && d.x <= x1 && d.y >= y0 && d.y <= y1;
			});
		const { layers } = editor;
		const found = new Set(editor.selection);
		for (const strip of strips) {
			const on = floors.get(strip.floor)!;
			for (const l of on.lines)
				if (layers[l.fields.layer] && within(strip, pointsOf(l.fields.points)))
					found.add(`line ${l.id}`);
			if (layers.beacons)
				for (const b of on.beacons)
					if (within(strip, [{ x: b.fields.x!, y: b.fields.y! }])) found.add(`beacon ${b.id}`);
			if (layers.checkpoints)
				for (const c of on.checkpoints)
					if (within(strip, [c.fields])) found.add(`checkpoint ${c.id}`);
			if (layers.rooms)
				for (const r of on.rooms) if (within(strip, [r.fields])) found.add(`room ${r.id}`);
			if (layers.walkable)
				for (const r of on.areas)
					if (within(strip, pointsOf(r.fields.points))) found.add(`area ${r.id}`);
		}
		editor.select(...found);
	}

	function click(p: Point, { shiftKey, altKey }: { shiftKey: boolean; altKey: boolean }): void {
		const spot = planAt(p);
		if (!spot) return;
		const [x, y, floor] = [cm(spot.x), cm(spot.y), spot.strip.floor];
		if (editor.placing) {
			const id = editor.placing;
			editor.placing = null;
			const spare = venue.get('beacon', id)?.fields.status === 'spare';
			const fields = { building: lab.building, floor, x, y, ...(spare && { status: 'mounted' }) };
			venue.edit([{ op: 'set', kind: 'beacon', id, fields }]);
			return;
		}
		const under = itemAt(p);
		if (editor.routing) {
			if (!under?.startsWith('checkpoint ')) return;
			const route = venue.get('route', editor.routing);
			const checkpoint = under.slice('checkpoint '.length);
			if (!route || route.fields.checkpoints.at(-1) === checkpoint) return;
			const fields = { checkpoints: [...route.fields.checkpoints, checkpoint] };
			venue.edit([{ op: 'set', kind: 'route', id: route.id, fields }]);
			return;
		}
		const id = crypto.randomUUID();
		switch (editor.tool) {
			case 'select':
				if (altKey && removeCorner(p)) return;
				if (under && shiftKey) editor.toggle(under);
				else if (under) editor.select(under);
				else if (!shiftKey) editor.select();
				return;
			case 'beacon': {
				const used = [...venue.items.beacon.values()].map((b) => b.fields.label);
				const label = freeName('New ', used);
				const fields = {
					label,
					status: 'mounted',
					building: lab.building,
					floor,
					x,
					y,
					createdAtMs: Date.now()
				};
				venue.edit([{ op: 'set', kind: 'beacon', id, fields }]);
				return editor.made(`beacon ${id}`);
			}
			case 'checkpoint': {
				const name = freeName(
					'CP',
					checkpoints.map((c) => c.fields.name)
				);
				venue.edit([{ op: 'set', kind: 'checkpoint', id, fields: { name, floor, x, y } }]);
				return editor.made(`checkpoint ${id}`);
			}
			case 'room':
				venue.edit([
					{ op: 'set', kind: 'room', id, fields: { number: '', use: 'office', floor, x, y } }
				]);
				return editor.made(`room ${id}`);
			default:
				addPoint(p, altKey);
		}
	}

	/** Shows where the next point of the line being drawn would go. */
	function aim(p: Point, free: boolean): void {
		if (!drawing || !camera) return;
		const strip = pen?.points.length ? strips.find((s) => s.floor === pen!.floor) : undefined;
		const spot = planAt(p, strip);
		if (!spot) return;
		const next = snapped(spot, spot.strip, free, pen?.points.at(-1));
		pen = {
			floor: spot.strip.floor,
			points: pen?.points ?? [],
			next,
			closed: editor.tool === 'area'
		};
	}

	function addPoint(p: Point, free: boolean): void {
		aim(p, free);
		if (!pen?.next) return;
		const { points, next } = pen;
		const px = (q: Point) => distance(q, next) * camera!.scale;
		if (points.length > 0 && px(points.at(-1)!) < 3) return;
		if (points.length > 2 && px(points[0]) < SNAP) {
			finish(true);
			return;
		}
		pen = { ...pen, points: [...points, { x: next.x, y: next.y }] };
	}

	function finish(joined = false): void {
		if (!pen) return;
		const id = crypto.randomUUID();
		const { floor, points } = pen;
		if (editor.tool === 'line' && points.length > 1) {
			const all = joined ? [...points, points[0]] : points;
			const fields = { floor, layer: editor.lineLayer, points: flat(all) };
			venue.edit([{ op: 'set', kind: 'line', id, fields }]);
		} else if (editor.tool === 'area' && points.length > 2) {
			const order = 1 + Math.max(0, ...areas.map((a) => a.fields.order));
			const fields = { floor, use: editor.areaUse, points: flat(points), order };
			venue.edit([{ op: 'set', kind: 'area', id, fields }]);
		}
		pen = null;
	}

	$effect(() => {
		void editor.tool;
		pen = null;
		hover = null;
	});

	function removeCorner(p: Point): boolean {
		const found = selectedCorner(p);
		if (!found || (only?.kind !== 'line' && only?.kind !== 'area')) return false;
		const { points } = only.fields;
		if (points.length <= (only.kind === 'line' ? 4 : 6)) return false;
		keep(new Map([[found.key, { points: points.toSpliced(2 * found.corner, 2) }]]));
		return true;
	}

	function dblclick(event: MouseEvent) {
		if (drawing) {
			finish();
			return;
		}
		if (readonly || (only?.kind !== 'line' && only?.kind !== 'area')) return;
		const p = at(event);
		const strip = strips.find((s) => s.floor === only.fields.floor);
		const spot = strip && planAt(p, strip);
		if (!spot || selectedCorner(p)) return;
		const corners = pointsOf(only.fields.points);
		const edges = corners.length - (only.kind === 'line' ? 1 : 0);
		for (let i = 0; i < edges; i++) {
			const on = onSegment(spot, corners[i], corners[(i + 1) % corners.length]);
			if (distance(on, spot) * camera!.scale > REACH) continue;
			const points = only.fields.points.toSpliced(2 * i + 2, 0, cm(on.x), cm(on.y));
			keep(new Map([[`${only.kind} ${only.id}`, { points }]]));
			return;
		}
	}

	function zoom(factor: number, around?: Point): void {
		looked = true;
		halt();
		if (camera) camera = zoomed(camera, around ?? middle, factor);
	}

	/** Not passive, so the page itself doesn't zoom or scroll. */
	function wheel(node: HTMLCanvasElement) {
		const turned = (event: WheelEvent) => {
			event.preventDefault();
			halt();
			const px = event.deltaMode === 1 ? 32 : 1;
			if (event.shiftKey && camera)
				camera = { ...camera, x: camera.x - (event.deltaX || event.deltaY) * px };
			else zoom(Math.exp((-event.deltaY * px) / (event.ctrlKey ? 120 : 480)), at(event));
		};
		node.addEventListener('wheel', turned, { passive: false });
		return () => node.removeEventListener('wheel', turned);
	}

	const ARROWS: Record<string, [number, number]> = {
		ArrowLeft: [-1, 0],
		ArrowRight: [1, 0],
		ArrowUp: [0, 1],
		ArrowDown: [0, -1]
	};

	const TOOLS = {
		v: 'select',
		b: 'beacon',
		c: 'checkpoint',
		r: 'room',
		w: 'line',
		a: 'area'
	} as const;

	function keydown(event: KeyboardEvent) {
		if (event.target instanceof Element && event.target.closest('input, textarea, select, dialog'))
			return;
		const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
		if (event.ctrlKey || event.metaKey) {
			if (readonly || (key !== 'z' && key !== 'y')) return;
			event.preventDefault();
			if (key === 'y' || event.shiftKey) venue.redo();
			else if (pen?.points.length) pen = { ...pen, points: pen.points.slice(0, -1) };
			else venue.undo();
			return;
		}
		const onButton = event.target instanceof Element && event.target.closest('button, a');
		if (key === ' ' && !onButton) {
			event.preventDefault();
			spaceDown = true;
		} else if (key === 'Escape') {
			// It closes an open list or menu first.
			if (document.querySelector('[popover]:popover-open:not([aria-hidden])')) return;
			if (gesture) cancel();
			else if (pen?.points.length) pen = null;
			else if (editor.placing || editor.routing) editor.placing = editor.routing = null;
			else if (editor.tool !== 'select') editor.pick('select');
			else editor.select();
		} else if (key === 'Enter' && drawing && !onButton) finish();
		else if (key === 'Backspace' && pen?.points.length)
			pen = { ...pen, points: pen.points.slice(0, -1) };
		else if ((key === 'Delete' || key === 'Backspace') && !readonly && editor.selection.size > 0) {
			venue.edit(deletion(venue, editor.selection));
			editor.select();
		} else if (key === '+' || key === '=') zoom(1.4);
		else if (key === '-') zoom(1 / 1.4);
		else if (key === '0') showFloor(null);
		else if (key in ARROWS && !onButton) {
			event.preventDefault();
			const [dx, dy] = ARROWS[key];
			if (editor.selection.size > 0 && !readonly) {
				const step = event.shiftKey ? 0.1 : 0.01;
				keep(shifted(dx * step, dy * step));
			} else if (camera) {
				halt();
				camera = { ...camera, x: camera.x - dx * 80, y: camera.y + dy * 80 };
			}
		} else if (key in TOOLS && !readonly) editor.pick(TOOLS[key as keyof typeof TOOLS]);
	}

	const cursor = $derived.by(() => {
		if (panning) return 'grabbing';
		if (spaceDown) return 'grab';
		if (editor.placing || editor.tool !== 'select') return 'crosshair';
		if (editor.routing) return hover?.startsWith('checkpoint ') ? 'copy' : 'default';
		if (hover) return !readonly && editor.selection.has(hover) ? 'move' : 'pointer';
		return 'default';
	});

	const hint = $derived.by(() => {
		if (editor.placing) return 'Click where the beacon is';
		if (editor.routing) return 'Click the checkpoints in walking order. Esc when done';
		switch (editor.tool) {
			case 'beacon':
				return 'Click where the beacon is';
			case 'checkpoint':
				return 'Click where the checkpoint is';
			case 'room':
				return 'Click inside the room';
			case 'line':
			case 'area':
				if (!pen?.points.length) return 'Click to start. Alt places freely, without snapping';
				return 'Enter or double-click to finish, Backspace takes back a point';
			default:
				return null;
		}
	});

	const measure = $derived.by(() => {
		if (!pen?.next || pen.points.length === 0) return null;
		const last = distance(pen.points.at(-1)!, pen.next);
		const total = lengthOf(flat([...pen.points, pen.next]));
		return pen.points.length > 1
			? `${last.toFixed(2)} m, ${total.toFixed(2)} m in all`
			: `${last.toFixed(2)} m`;
	});

	const nearest = $derived.by(() => {
		if (!camera) return null;
		return stripAt(strips, fromScreen(camera, middle).y)?.floor ?? null;
	});
</script>

<svelte:window
	onkeydown={keydown}
	onkeyup={(e) => e.key === ' ' && (spaceDown = false)}
	onblur={() => (spaceDown = false)}
/>

<div class="map" bind:this={host} style:--cover="{narrow ? 0 : cover}px">
	<canvas
		bind:this={canvas}
		tabindex="0"
		class={{ clicked }}
		onblur={() => (clicked = false)}
		aria-label="Map of {lab.building}. Everything on it is also in the list beside it."
		style:cursor
		onpointerdown={pointerdown}
		onpointermove={pointermove}
		onpointerup={pointerup}
		onpointercancel={cancel}
		onpointerleave={() => {
			pointer = null;
			hover = null;
		}}
		ondblclick={dblclick}
		{@attach wheel}
	></canvas>

	{#if hint}<p class="hint" role="status">{hint}</p>{/if}

	<MapControls
		{lab}
		floors={strips.map((s) => s.floor)}
		{nearest}
		onfloor={showFloor}
		onzoom={(factor) => zoom(factor)}
		position={measure ??
			(here && `${here.strip.floor}: ${here.x.toFixed(2)}, ${here.y.toFixed(2)}`)}
	/>
</div>

{#snippet preview()}
	<div style="display: grid; block-size: 420px"><Self lab={demoLab(['route r1'])} /></div>
{/snippet}

<style>
	.map {
		position: relative;
		overflow: hidden;
		min-block-size: 0;
		background: var(--map-ground);
		container: map / inline-size;
	}

	canvas {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		touch-action: none;
		outline: none;
	}

	canvas:focus-visible:not(.clicked) {
		box-shadow: inset 0 0 0 2px var(--focus);
	}

	.hint {
		position: absolute;
		inset-block-start: 14px;
		inset-inline: 72px calc(12px + var(--cover));
		inline-size: fit-content;
		margin-inline: auto;
		padding: 8px 16px;
		border-radius: var(--r-xs);
		background: var(--text);
		color: var(--bg);
		font: var(--type-ui-strong);
		text-wrap: balance;
		pointer-events: none;
	}

	@container map (max-width: 800px) {
		.hint {
			inset-block: auto 72px;
			inset-inline: 12px;
		}
	}
</style>
