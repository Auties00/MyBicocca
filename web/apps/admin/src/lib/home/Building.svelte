<script lang="ts" module>
	import type { Point } from '#lib/lab/stack.ts';

	export { preview };

	/** How far a floor reaches beyond its walls, in metres. */
	const MARGIN = 0.8;
	/** Seen from the front and above: what is further back is drawn up and to the right. */
	const LEAN = 0.62;
	const DEPTH = 0.56;
	const seen = ({ x, y }: Point): Point => ({ x: x + LEAN * y, y: -DEPTH * y });
</script>

<script lang="ts">
	import type { Item } from '@mybicocca/lab-server/protocol';
	import { resolve } from '$app/paths';
	import { attention, isPressing } from '#lib/lab/attention.ts';
	import { crowdedItems } from '#lib/lab/demo.ts';
	import { VIEWER_RIGHTS } from '@mybicocca/lab-server/rights';
	import { demoSite } from '#lib/people/demo.ts';
	import { demoServer } from '#lib/lab/demo.ts';
	import Self from './Building.svelte';
	import { factsOf, wallsOf, type Facts } from './facts.ts';

	interface Props {
		facts: Facts;
		/** By floor, as SVG path data; empty until they are loaded. */
		walls: ReadonlyMap<string, string>;
	}

	/** The floors above each other with their beacons, each a way to that floor on the map. */
	let { facts, walls }: Props = $props();

	const checked = $derived(
		new Set(
			attention(facts.beacons, facts.readings)
				.filter((e) => e.concerns.some(isPressing))
				.map((e) => e.beacon.id)
		)
	);

	const slab = ({ bounds: [x0, y0, x1, y1] }: Item<'floor'>['fields']) => [
		{ x: x0 - MARGIN, y: y0 - MARGIN },
		{ x: x1 + MARGIN, y: y0 - MARGIN },
		{ x: x1 + MARGIN, y: y1 + MARGIN },
		{ x: x0 - MARGIN, y: y1 + MARGIN }
	];

	/** Everything is sized by how long the building is, as that is what fills the card. */
	const size = $derived.by(() => {
		const all = facts.floors.map((f) => f.fields.bounds);
		const long = Math.max(...all.map(([x0, , x1]) => x1 - x0));
		const deep = Math.max(...all.map(([, y0, , y1]) => y1 - y0)) + 2 * MARGIN;
		return { storey: DEPTH * deep + long * 0.03, dot: long / 220, bad: long / 130 };
	});

	/** From the lowest up, so that each covers the one below it. */
	const floors = $derived(
		facts.floors.toReversed().map(({ id, fields }, i) => {
			const corners = slab(fields).map(seen);
			const placed = facts.beacons.filter(
				(b) => b.fields.floor === id && b.fields.status === 'mounted' && b.fields.x != null
			);
			return {
				id,
				up: -i * size.storey,
				corners,
				beacons: placed.map((b) => ({
					id: b.id,
					bad: checked.has(b.id),
					...seen({ x: b.fields.x!, y: b.fields.y! })
				}))
			};
		})
	);

	const box = $derived.by(() => {
		const all = floors.flatMap((f) => f.corners.map((c) => ({ x: c.x, y: c.y + f.up })));
		const [xs, ys] = [all.map((p) => p.x), all.map((p) => p.y)];
		const [x, y] = [Math.min(...xs) - 1, Math.min(...ys) - 2];
		return { x, y, width: Math.max(...xs) + 1 - x, height: Math.max(...ys) + 1 - y };
	});

	const share = (part: number, of: number) => `${((100 * part) / of).toFixed(2)}%`;
	const said = (f: (typeof floors)[number]) => {
		const bad = f.beacons.filter((b) => b.bad).length;
		const beacons = f.beacons.length === 1 ? 'beacon' : 'beacons';
		return `Floor ${f.id}, ${f.beacons.length} ${beacons}${bad ? `, ${bad} to check` : ''}`;
	};
</script>

{#if floors.length > 0}
	<div class="building" style:--ratio={box.width / box.height}>
		{#each floors as f, i (f.id)}
			{@const [front, , back] = f.corners}
			{@const bad = f.beacons.some((b) => b.bad)}
			<a
				href="{resolve('/lab')}#floor-{encodeURIComponent(f.id)}"
				aria-label={said(f)}
				style:--order={i}
				style:z-index={i}
			>
				<svg viewBox="{box.x} {box.y - f.up} {box.width} {box.height}" aria-hidden="true">
					<path class="slab" d="M{f.corners.map((c) => `${c.x} ${c.y}`).join('L')}Z" />
					<path
						class="walls"
						d={walls.get(f.id) ?? ''}
						transform="matrix(1 0 {LEAN} {-DEPTH} 0 0)"
					/>
					{#each f.beacons as b (b.id)}
						<circle class={{ bad: b.bad }} cx={b.x} cy={b.y} r={b.bad ? size.bad : size.dot} />
					{/each}
				</svg>
				<span
					class="name figures"
					style:inset-block-start={share(front.y + f.up - box.y, box.height)}
				>
					{f.id}
				</span>
				<span
					class={['count figures', { bad, none: f.beacons.length === 0 }]}
					style:inset-block-start={share((front.y + back.y) / 2 + f.up - box.y, box.height)}
				>
					{f.beacons.length || '–'}
				</span>
			</a>
		{/each}
	</div>
{/if}

{#snippet preview()}
	{@const api = demoServer({ items: crowdedItems() }).api}
	{@const look = demoSite(VIEWER_RIGHTS)}
	{#await Promise.all([factsOf('Demo', api, look.may), wallsOf(api)]) then [some, paths]}
		<div style="max-inline-size: 900px; padding: 20px; background: var(--surface)">
			<Self facts={some} walls={paths} />
		</div>
	{/await}
{/snippet}

<style>
	.building {
		position: relative;
		inline-size: min(100% - 72px, var(--highest, 58dvh) * var(--ratio));
		aspect-ratio: var(--ratio);
		margin-inline: 30px 42px;
	}

	/* Only the drawing itself catches the pointer: the floors' boxes lie over each other. */
	a {
		position: absolute;
		inset: 0;
		color: var(--text-muted);
		text-decoration: none;
		pointer-events: none;
		transition: translate 220ms cubic-bezier(0.2, 0.7, 0.2, 1);
	}

	svg {
		inline-size: 100%;
		block-size: 100%;
		overflow: visible;
	}

	.slab {
		fill: var(--surface-raised);
		stroke: var(--border-strong);
		stroke-width: 1px;
		vector-effect: non-scaling-stroke;
		pointer-events: auto;
		transition:
			fill 150ms,
			stroke 150ms;
	}

	.walls {
		fill: none;
		stroke: var(--map-wall);
		stroke-width: 1px;
		vector-effect: non-scaling-stroke;
		opacity: 0.55;
	}

	circle {
		fill: var(--halo-dot);
	}

	circle.bad {
		fill: var(--accent);
		stroke: var(--surface-raised);
		stroke-width: 1.5px;
		vector-effect: non-scaling-stroke;
	}

	.name {
		position: absolute;
		inset-inline-start: -30px;
		display: grid;
		place-items: center;
		min-inline-size: 26px;
		block-size: 26px;
		padding-inline: 5px;
		border-radius: 9px;
		font: var(--type-ui-strong);
		translate: 0 -78%;
		pointer-events: auto;
		transition:
			background-color 150ms,
			color 150ms;
	}

	/* With a dot like those on the plan, as it counts them. */
	.count {
		position: absolute;
		inset-inline-end: -42px;
		display: flex;
		align-items: center;
		justify-content: end;
		gap: 9px;
		inline-size: 36px;
		translate: 0 -50%;
		transition: color 150ms;
	}

	.count::before {
		content: '';
		inline-size: 5px;
		block-size: 5px;
		border-radius: 50%;
		background: var(--halo-dot);
	}

	.count.none::before {
		display: none;
	}

	.count.bad::before {
		background: var(--accent);
	}

	a:hover .count,
	a:focus-visible .count {
		color: var(--on-container);
	}

	a:hover .slab,
	a:focus-visible .slab {
		fill: var(--surface-hover);
		stroke: var(--border-strong);
	}

	a:hover .name,
	a:focus-visible .name {
		background: var(--container);
		color: var(--on-container);
	}

	a:focus-visible {
		outline: none;
	}

	a:focus-visible .name {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	/* The floors above make room for the one that is looked at. */
	a:hover ~ a,
	a:focus-visible ~ a {
		translate: 0 -10px;
	}

	@media (prefers-reduced-motion: reduce) {
		a {
			transition: none;
		}
	}
</style>
