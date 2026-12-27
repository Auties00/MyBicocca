<script lang="ts" module>
	export { preview };

	const sample = $state({ t: 0.4 });
</script>

<script lang="ts">
	import BeaconFigure from './BeaconFigure.svelte';
	import Self from './Flight.svelte';
	import { Flights, HERO } from './flight.svelte.ts';

	let { flights }: { flights: Flights } = $props();

	$effect(() => () => flights.stop());
</script>

<div class="air" aria-hidden="true">
	{#each flights.flyers as f (f.id)}
		<div class="layer" style:clip-path="inset({f.clip[0]}px 0 calc(100% - {f.clip[1]}px))">
			<div
				class={['flyer', { fading: f.fading }]}
				style:transform="translate({f.x - f.size / 2}px, {f.y - f.size / 2}px)"
			>
				<BeaconFigure
					id={f.id}
					print={f.print}
					size={f.size}
					room={HERO}
					turn={f.progress}
					spin={f.spin * f.progress}
					chosen={f.opening}
					off={f.off}
				/>
			</div>
		</div>
	{/each}
</div>

{#snippet preview()}
	<label style="display: flex; align-items: center; gap: 12px">
		From the list to the details
		<input type="range" min="0" max="1" step="0.01" bind:value={sample.t} />
	</label>
	<div style="display: flex; align-items: center; gap: 32px; block-size: {HERO}px">
		{#each ['b1', 'b2'] as id (id)}
			<div style="display: grid; place-items: center; inline-size: {HERO}px">
				<BeaconFigure
					{id}
					print={{ name: 'B12', below: 'Demo - 1' }}
					size={40 + (HERO - 40) * sample.t}
					room={HERO}
					turn={sample.t}
					chosen
				/>
			</div>
		{/each}
	</div>
	<Self flights={new Flights()} />
{/snippet}

<style>
	.air,
	.layer {
		position: fixed;
		inset: 0;
		z-index: var(--z-raised);
		pointer-events: none;
	}

	.flyer {
		position: absolute;
		inset: 0 auto auto 0;
		transition: opacity 180ms;
	}

	.fading {
		opacity: 0;
	}
</style>
