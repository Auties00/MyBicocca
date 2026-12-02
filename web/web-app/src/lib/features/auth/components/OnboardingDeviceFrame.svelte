<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();
</script>

<!--
	Adaptive Carta web viewport preview (same design ethos as ThemePreview.svelte):
	- Narrow container (< 340px, phones): renders as a crisp mobile web viewport (9 / 14).
	- Wide container (>= 340px, tablets & desktops): renders as a Carta desktop web window (16 / 10.5).
	No synthetic hardware bezels; pure Carta tokens, hairlines, and elevation.
-->
<div class="preview-shell" aria-hidden="true">
	<div class="viewport">
		{@render children()}
		<div class="shield"></div>
	</div>
</div>

<style>
	.preview-shell {
		container: preview / inline-size;
		display: grid;
		place-items: center;
		inline-size: 100%;
		block-size: 100%;
		min-inline-size: 0;
		min-block-size: 0;
	}

	.viewport {
		position: relative;
		inline-size: min(100%, 268px);
		aspect-ratio: 9 / 13.4;
		max-block-size: min(46dvh, 410px);
		border-radius: var(--r-lg);
		background: var(--bg);
		color: var(--text);
		box-shadow:
			var(--elev-2),
			inset 0 0 0 1px var(--hairline-strong);
		overflow: hidden;
	}

	.shield {
		position: absolute;
		inset: 0;
		z-index: 10;
		pointer-events: all;
	}

	@container preview (width >= 440px) {
		.viewport {
			inline-size: 100%;
			max-inline-size: 620px;
			max-block-size: none;
			aspect-ratio: 16 / 10.6;
			border-radius: var(--r-lg);
			box-shadow:
				var(--elev-3),
				inset 0 0 0 1px var(--hairline-strong);
		}
	}
</style>
