<script lang="ts">
	import { getLab } from '#lib/lab/lab.ts';
	import Phones from '#lib/lab/Phones.svelte';

	const lab = $derived(getLab()());
</script>

<main><Phones {lab} /></main>

<style>
	main {
		overflow-y: auto;
		padding: 24px 16px;
	}
</style>
