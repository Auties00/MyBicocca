<script lang="ts">
	import { getLab } from '#lib/lab/lab.ts';
	import People from '#lib/lab/People.svelte';

	const lab = $derived(getLab()());
</script>

<!-- Someone who becomes a viewer or an editor starts with a fresh page. -->
<main>
	{#key lab.readonly}<People {lab} />{/key}
</main>

<style>
	main {
		overflow-y: auto;
		padding: 24px 16px;
	}
</style>
