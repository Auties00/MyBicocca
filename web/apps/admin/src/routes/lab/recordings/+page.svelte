<script lang="ts">
	import { getLab } from '#lib/lab/lab.ts';
	import Recordings from '#lib/lab/Recordings.svelte';

	const lab = $derived(getLab()());
</script>

<main><Recordings {lab} /></main>

<style>
	main {
		min-block-size: 0;
		min-inline-size: 0;
	}
</style>
