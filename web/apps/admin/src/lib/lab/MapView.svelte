<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	/* eslint-disable svelte/prefer-svelte-reactivity -- built anew on each run, never changed in place */
	import type { Edit, Item } from '@mybicocca/lab-server/protocol';
	import { onMount } from 'svelte';
	import { demoLab } from './demo.ts';
	import {
		draw,
		gridImage,
		pathsOf,
		readPalette,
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
	import { deletion, doubledBeacons, freeName } from './items.ts';
	import type { Lab } from './lab.ts';
	import MapControls from './MapControls.svelte';
	import Self from './MapView.svelte';
	import {
		extent,
		framing,
		fromScreen,
		stack,
		stripAt,
		toDrawing,
		toPlan,
		zoomed,
		type Camera,
		type Point,
		type Strip
	} from './stack.ts';

	let { lab }: { lab: Lab } = $props();

	const { venue, editor, walkable, readonly } = $derived(lab);

	/** Pixels around an item that still count as on it. */
	const REACH = 11;
	const SNAP = 10;
	const WIDE = { left: 104, right: 24, top: 24, bottom: 68 };
	const NARROW = { left: 32, right: 12, top: 72, bottom: 72 };

	let host = $state<HTMLElement>();
	let canvas = $state<HTMLCanvasElement>();
	let palette = $state.raw<Palette>();
	let size = $state.raw({ width: 0, height: 0 });
	/** Room for the controls that lie over the map. */
	const margin = $derived(size.width < 600 ? NARROW : WIDE);
	let camera = $state.raw<Camera | null>(null);
	let pointer = $state.raw<Point | null>(null);
	let hover = $state<string | null>(null);
	let pen = $state.raw<Pen | null>(null);
	let box = $state.raw<[Point, Point] | null>(null);
	let draft = $state.raw<ReadonlyMap<string, Fields>>(new Map());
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
			doubled: new Set(doubled.keys()),
			draft,
			layers: { ...editor.layers },
			selection: editor.selection,
			tool: editor.tool,
			hover,
			pen,
			box
		}
	);

	$effect(() => {
		const [context, now, colours] = [canvas?.getContext('2d'), scene, palette];
		if (!context || !now || !colours || !now.width) return;
		const frame = requestAnimationFrame(() => {
			const [w, h] = [now.width, now.height].map((v) => Math.round(v * devicePixelRatio));
			if (context.canvas.width !== w) context.canvas.width = w;
			if (context.canvas.height !== h) context.canvas.height = h;
			draw(context, now, colours);
		});
		return () => cancelAnimationFrame(frame);
	});

	onMount(() => {
		const read = () => (palette = readPalette(host!));
		read();
		void document.fonts.ready.then(read);
		const theme = matchMedia('(prefers-color-scheme: dark)');
		theme.addEventListener('change', read);
		const resize = new ResizeObserver(([entry]) => {
			const { width, height } = entry.contentRect;
			size = { width, height };
		});
		resize.observe(host!);
		return () => {
			theme.removeEventListener('change', read);
			resize.disconnect();
		};
	});

	/** Whether the person has looked elsewhere than at the whole building. */
	let looked = false;

	$effect(() => {
		if (!looked && strips.length > 0 && size.width > 0)
			camera = framing(extent(strips), size, margin);
	});

	let flight = 0;

	function fly(to: Camera): void {
		cancelAnimationFrame(flight);
		looked = true;
		const start = camera;
		if (!start || matchMedia('(prefers-reduced-motion: reduce)').matches) {
			camera = to;
			return;
		}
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

	$effect(() => {
		const wanted = editor.shown;
		if (!wanted || !camera) return;
		editor.shown = null;
		const spots = spotsOf(wanted.key).flatMap(({ floor, points }) => {
			const strip = strips.find((s) => s.floor === floor);
			return strip ? points.map((p) => toDrawing(strip, p)) : [];
		});
		if (spots.length === 0) return;
		const [x0, y0, x1, y1] = boxOf(spots.flatMap((p) => [p.x, p.y]));
		const around = 6;
		fly(framing([x0 - around, y0 - around, x1 + around, y1 + around], size, margin));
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
			camera.scale > 14 ? REACH / camera.scale : 0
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
		cancelAnimationFrame(flight);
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
				const fields = { label, status: 'mounted', building: lab.building, floor, x, y };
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
		const middle = around ?? { x: size.width / 2, y: size.height / 2 };
		looked = true;
		if (camera) camera = zoomed(camera, middle, factor);
	}

	/** Not passive, so the page itself doesn't zoom or scroll. */
	function wheel(node: HTMLCanvasElement) {
		const turned = (event: WheelEvent) => {
			event.preventDefault();
			cancelAnimationFrame(flight);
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
			} else if (camera) camera = { ...camera, x: camera.x - dx * 80, y: camera.y + dy * 80 };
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
		const middle = fromScreen(camera, { x: size.width / 2, y: size.height / 2 });
		return stripAt(strips, middle.y)?.floor ?? null;
	});
</script>

<svelte:window
	onkeydown={keydown}
	onkeyup={(e) => e.key === ' ' && (spaceDown = false)}
	onblur={() => (spaceDown = false)}
/>

<div class="map" bind:this={host}>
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
		background: var(--surface-sunken);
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
		inset-block-start: 12px;
		inset-inline: 72px 12px;
		inline-size: fit-content;
		margin-inline: auto;
		padding: 6px 12px;
		border-radius: var(--r-xs);
		background: var(--text);
		color: var(--bg);
		font: var(--type-ui);
		pointer-events: none;
	}

	@media (max-width: 800px) {
		.hint {
			inset-block: auto 72px;
			inset-inline: 12px;
		}
	}
</style>
