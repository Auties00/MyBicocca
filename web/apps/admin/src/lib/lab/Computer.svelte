<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import Self from './Computer.svelte';

	/** A laptop from behind, to stand beside the phones' drawings. */
	let { width = 112 }: { width?: number } = $props();

	const id = $props.id();
</script>

<svg viewBox="0 0 160 118" {width} aria-hidden="true">
	<defs>
		<linearGradient id="{id}-lid" x1="0" y1="0" x2="1" y2="1">
			<stop offset="0" stop-color="#b4b1b3" />
			<stop offset="1" stop-color="#8b888b" />
		</linearGradient>
		<linearGradient id="{id}-base" x1="0" y1="0" x2="0" y2="1">
			<stop offset="0" stop-color="#a5a2a4" />
			<stop offset="1" stop-color="#6d6a6d" />
		</linearGradient>
	</defs>
	<path fill="#5f5c5f" d="M13 13.5 Q13 8 18.5 7.6 L140 1.6 Q146 1.4 146.4 7 L150 92 L16 99 Z" />
	<path
		fill="url(#{id}-lid)"
		d="M16 14 Q16 9 21 8.8 L141 3 Q147.6 2.8 148 9 L152 92.6 L19 99.4 Z"
	/>
	<path
		fill="#fff"
		opacity="0.22"
		d="M21 8.8 L141 3 Q143 2.9 144.6 3.7 L22 9.8 Q17.5 10 17.4 15 L16 14 Q16 9 21 8.8 Z"
	/>
	<circle cx="83.5" cy="50" r="7.5" fill="#fff" opacity="0.3" />
	<path fill="#4a484a" d="M19 97 L152 90.4 L152.4 94.6 L19.2 101.4 Z" />
	<path
		fill="url(#{id}-base)"
		d="M9 101.6 L153.4 94.2 L158 97.8 Q158.6 104 152 104.6 L17 112 Q9 112 9 105 Z"
	/>
	<path fill="#fff" opacity="0.25" d="M9 101.6 L153.4 94.2 L155 95.4 L9.4 103 Z" />
</svg>

{#snippet preview()}
	<div style="display: flex; align-items: end; gap: 24px"><Self /><Self width={60} /></div>
{/snippet}

<style>
	svg {
		display: block;
		block-size: auto;
	}
</style>
