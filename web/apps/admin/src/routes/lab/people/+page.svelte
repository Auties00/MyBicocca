<script lang="ts">
	import { getLab } from '#lib/lab/lab.ts';
	import People from '#lib/lab/People.svelte';

	const lab = $derived(getLab()());
</script>

<main><People {lab} /></main>

<style>
	main {
		overflow-y: auto;
		padding: 24px 16px;
	}
</style>
