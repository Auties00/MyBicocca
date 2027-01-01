<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	/** The demo's calendar, from android/tools/screenshots. */
	import calendar from './calendar.webp';
	import Self from './Phone.svelte';

	interface Props {
		/** Fills the screen; what the app calls 1 dp is `--dp` there. */
		children: Snippet;
	}

	/** A Galaxy S25 Ultra, 411 wide and 891 tall for apps, that shows the app's calendar. It is as tall as `--phone`. */
	let { children }: Props = $props();
</script>

<div class="phone" aria-label="How it looks in the app" role="group">
	<span class="button volume"></span>
	<span class="button power"></span>
	<div class="screen" style:--behind="url({calendar})">{@render children()}</div>
	<span class="camera"></span>
</div>

{#snippet preview()}
	<div style="--phone: 640px"><Self><span></span></Self></div>
{/snippet}

<style>
	/* Samsung's measures: a body of 77.6 by 162.8 mm, with a screen of 6.9 inches. */
	.phone {
		--mm: calc(var(--phone) / 162.8);
		position: relative;
		display: grid;
		place-items: center;
		inline-size: calc(77.6 * var(--mm));
		block-size: var(--phone);
		border-radius: calc(5.6 * var(--mm));
		background: linear-gradient(160deg, #c9c6c0, #a3a09b 45%, #8a8783);
		box-shadow:
			inset 0 0 0 calc(0.2 * var(--mm)) #5f5d5a,
			0 calc(3 * var(--mm)) calc(9 * var(--mm)) #0008;
	}

	/* The black edge around the screen, inside the titanium. */
	.phone::before {
		position: absolute;
		inset: calc(1 * var(--mm));
		border-radius: calc(4.6 * var(--mm));
		background: #000;
		content: '';
	}

	.button {
		position: absolute;
		inset-inline-start: 100%;
		inline-size: calc(0.55 * var(--mm));
		border-radius: 0 calc(0.4 * var(--mm)) calc(0.4 * var(--mm)) 0;
		background: linear-gradient(90deg, #55534f, #a3a09b);
	}

	.volume {
		inset-block-start: calc(30.7 * var(--mm));
		block-size: calc(21.4 * var(--mm));
	}

	.power {
		inset-block-start: calc(61.7 * var(--mm));
		block-size: calc(11.6 * var(--mm));
	}

	.screen {
		position: relative;
		container-type: size;
		display: grid;
		inline-size: calc(73.4 * var(--mm));
		aspect-ratio: 411 / 891;
		border-radius: calc(3.5 * var(--mm));
		background: var(--behind) center / cover;
		overflow: clip;
	}

	/* On top of whatever is shown, in line with the clock. */
	.camera {
		position: absolute;
		inset-block-start: calc(3.8 * var(--mm));
		inline-size: calc(3.3 * var(--mm));
		aspect-ratio: 1;
		border-radius: 50%;
		background: radial-gradient(#1d2430, #05070a 45%, #000 60%);
	}

	/* All of them lie on the whole screen. */
	.screen > :global(*) {
		--dp: calc(100cqw / 411);
		grid-area: 1 / 1;
		min-inline-size: 0;
		min-block-size: 0;
	}
</style>
