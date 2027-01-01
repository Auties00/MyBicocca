<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	/** The demo's calendar, from apps/consumer/tools/screenshots. */
	import calendar from './calendar-web.webp';
	import Self from './Laptop.svelte';

	interface Props {
		/** Fills the screen; what the web app calls 1 px is `--dp` there. */
		children: Snippet;
	}

	/** A laptop whose browser is 1280 wide and 800 tall and shows the web app's calendar. It is as wide as `--laptop`. */
	let { children }: Props = $props();
</script>

<div class="laptop" aria-label="How it looks on a computer" role="group">
	<div class="lid">
		<span class="camera"></span>
		<div class="screen" style:--behind="url({calendar})">{@render children()}</div>
	</div>
	<div class="base"></div>
</div>

{#snippet preview()}
	<div style="--laptop: 860px"><Self><span></span></Self></div>
{/snippet}

<style>
	/* A 13 inch one: a lid of 300 by 195 mm, on a base that looks wider because it is nearer. */
	.laptop {
		--mm: calc(var(--laptop) / 330);
		display: grid;
		justify-items: center;
		inline-size: var(--laptop);
		block-size: calc(204 * var(--mm));
		grid-template-rows: auto 1fr;
	}

	.lid {
		position: relative;
		padding: calc(7 * var(--mm)) calc(7 * var(--mm)) calc(9.25 * var(--mm));
		border-radius: calc(9 * var(--mm)) calc(9 * var(--mm)) 0 0;
		background: #0a0a0b;
		box-shadow: inset 0 0 0 calc(0.9 * var(--mm)) #8f8d8b;
	}

	.camera {
		position: absolute;
		inset-block-start: calc(3.2 * var(--mm));
		inset-inline-start: calc(50% - 0.9 * var(--mm));
		inline-size: calc(1.8 * var(--mm));
		aspect-ratio: 1;
		border-radius: 50%;
		background: radial-gradient(#26364a, #0d1118 60%);
	}

	.screen {
		container-type: size;
		display: grid;
		inline-size: calc(286 * var(--mm));
		aspect-ratio: 1280 / 800;
		border-radius: calc(2 * var(--mm)) calc(2 * var(--mm)) 0 0;
		background: var(--behind) center / cover;
		overflow: clip;
	}

	.base {
		position: relative;
		inline-size: 100%;
		border-radius: calc(1 * var(--mm)) calc(1 * var(--mm)) calc(14 * var(--mm))
			calc(14 * var(--mm)) / calc(1 * var(--mm)) calc(1 * var(--mm)) calc(6.5 * var(--mm))
			calc(6.5 * var(--mm));
		background: linear-gradient(#dcd9d5, #b3b0ac 30%, #8c8986 62%, #4d4b49);
		box-shadow: 0 calc(6 * var(--mm)) calc(12 * var(--mm)) calc(-4 * var(--mm)) #000c;
	}

	/* Where a finger opens the lid. */
	.base::before {
		position: absolute;
		inset: 0 calc(50% - 25 * var(--mm)) auto;
		block-size: calc(3.2 * var(--mm));
		border-radius: 0 0 calc(3.2 * var(--mm)) calc(3.2 * var(--mm));
		background: linear-gradient(90deg, #7d7a77, #a8a5a1 12%, #a8a5a1 88%, #7d7a77);
		content: '';
	}

	/* All of them lie on the whole screen. */
	.screen > :global(*) {
		--dp: calc(100cqw / 1280);
		grid-area: 1 / 1;
		min-inline-size: 0;
		min-block-size: 0;
	}
</style>
