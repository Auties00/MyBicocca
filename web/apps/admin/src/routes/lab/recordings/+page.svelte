<script lang="ts">
	import { getLab } from '#lib/lab/lab.ts';
	import Recordings from '#lib/lab/Recordings.svelte';

	const lab = $derived(getLab()());
</script>

<main><Recordings {lab} /></main>

<style>
	main {
		overflow-y: auto;
		padding: 24px 16px;
	}
</style>
