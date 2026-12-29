<script lang="ts">
	import { getLab } from '#lib/lab/lab.ts';
	import MapPage from '#lib/lab/MapPage.svelte';

	const lab = $derived(getLab()());
</script>

<main>
	{#key lab.building}<MapPage {lab} />{/key}
</main>

<style>
	main {
		display: grid;
		min-block-size: 0;
	}
</style>
