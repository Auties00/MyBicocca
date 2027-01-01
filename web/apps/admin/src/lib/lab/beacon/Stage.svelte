<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Item } from '@mybicocca/lab-server/protocol';
	import Dialog from '#lib/ui/Dialog.svelte';
	import { demoLab } from '../demo.ts';
	import { printOf } from '../items.ts';
	import type { Lab } from '../lab.ts';
	import { still } from '#lib/ui/still.ts';
	import { briefly } from '#lib/when.ts';
	import BeaconFigure from './BeaconFigure.svelte';
	import { HERO, type Flights } from './flight.svelte.ts';
	import Slots from './Slots.svelte';
	import Self from './Stage.svelte';

	interface Props {
		lab: Lab;
		beacon: Item<'beacon'>;
		flights?: Flights;
		/** The part of the page it scrolls with. */
		scroller?: HTMLElement;
		/** Degrees the halo is turned by. */
		spin?: number;
		/** Others were heard since: the halo breathes. */
		quiet?: boolean;
		/** From 0 to 1: how far it has been scrolled out of view. */
		shrunk?: number;
	}

	/** A beacon at its largest, with what matters most in the corners. */
	let { lab, beacon, flights, scroller, spin = 0, quiet = false, shrunk = 0 }: Props = $props();

	const { fields, id } = $derived(beacon);
	const reading = $derived(lab.venue.readings.get(id));
	const away = $derived(!!flights && ['row', 'mark'].some((w) => flights.aloft.has(`${w} ${id}`)));

	const heard = $derived(
		[
			fields.txPower != null && `Tx ${fields.txPower}`,
			reading?.rssi != null && `${reading.rssi} dBm`,
			reading ? briefly(reading.seenAtMs) : 'Never heard'
		]
			.filter(Boolean)
			.join(' · ')
			.replaceAll('-', '−')
	);

	const gone = $derived(still() ? 0 : shrunk);

	let looking = $state(false);
	let broken = $state<string>();
	const photo = $derived(
		fields.photo && fields.photo !== broken ? lab.api.photoUrl(fields.photo) : undefined
	);

	function hero(node: HTMLElement) {
		if (flights && scroller) flights.hero = { node, scroller };
		return () => {
			if (flights?.hero?.node === node) flights.hero = null;
		};
	}
</script>

<div class="stage">
	<!-- Only moved and scaled: drawing it again at every size would make the list stutter. -->
	<span
		class={['hero', { away, plain: flights?.arrivedPlainly === id }]}
		style:scale={1 - 0.6 * gone}
		style:translate="0 {gone * HERO * 0.3}px"
		{@attach hero}
	>
		<BeaconFigure
			{id}
			print={printOf(beacon)}
			size={HERO}
			turn={1}
			{spin}
			chosen
			off={fields.status !== 'mounted'}
			{quiet}
		/>
	</span>
	<div class="corner">
		{#if fields.building}<span class="pill strong">{fields.building}</span>{/if}
		<span class="pill">{fields.floor ? `Floor ${fields.floor}` : 'No floor'}</span>
	</div>
	{#if photo}
		<button class="photo" aria-label="Show the photo" onclick={() => (looking = true)}>
			<img src={photo} alt="" onerror={() => (broken = fields.photo ?? undefined)} />
		</button>
	{/if}
	<div class="foot">
		<Slots {fields} />
		<span class="pill figures">{heard}</span>
	</div>
</div>
<Dialog bind:open={looking} title="Where {fields.label} is" width={900}>
	{#if looking}<img class="large" src={photo} alt={fields.place ?? ''} />{/if}
</Dialog>

{#snippet preview()}
	{@const demo = demoLab()}
	<div style="display: flex; gap: 16px">
		{#each [...demo.venue.items.beacon.values()] as one (one.id)}
			<div style="inline-size: 328px"><Self lab={demo} beacon={one} /></div>
		{/each}
	</div>
{/snippet}

<style>
	.stage {
		position: relative;
		display: grid;
		justify-items: center;
		padding: 10px 10px 42px;
		border-radius: var(--r-lg);
		background: linear-gradient(var(--surface-hover), var(--surface-sunken));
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

	.corner {
		position: absolute;
		inset: 10px auto auto 10px;
		display: grid;
		justify-items: start;
		gap: 5px;
	}

	.pill {
		padding: 2px 9px;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: var(--surface-raised);
		color: var(--text-muted);
		font: var(--type-label);
		white-space: nowrap;
	}

	.strong {
		color: var(--text);
	}

	.photo {
		position: absolute;
		inset: 10px 10px auto auto;
		overflow: hidden;
		inline-size: 60px;
		block-size: 60px;
		border-radius: 13px;
		box-shadow: 0 0 0 1px var(--border-strong);
	}

	.photo img {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		transition: scale 200ms var(--ease-out);
	}

	.photo:hover img {
		scale: 1.06;
	}

	.foot {
		position: absolute;
		inset: auto 10px 10px;
		display: flex;
		align-items: end;
		justify-content: space-between;
		gap: 6px;
	}

	.large {
		max-inline-size: 100%;
		max-block-size: calc(100dvh - 140px);
		margin-inline: auto;
		border-radius: var(--r-md);
	}
</style>
