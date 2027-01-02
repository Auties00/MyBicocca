<script lang="ts">
	import Browser from '#lib/lab/Browser.svelte';
	import Clashes from '#lib/lab/Clashes.svelte';
	import Inspector from '#lib/lab/Inspector.svelte';
	import { getLab } from '#lib/lab/lab.ts';
	import MapView from '#lib/lab/MapView.svelte';
	import Selected from '#lib/lab/Selected.svelte';
	import Toolbar from '#lib/lab/Toolbar.svelte';

	const lab = $derived(getLab()());
	const { editor, venue, readonly } = $derived(lab);

	const only = $derived(
		editor.selection.size === 1 ? venue.find([...editor.selection][0]) : undefined
	);
</script>

<main>
	<div class="stage">
		<MapView {lab} />
		{#if !readonly}<Toolbar {lab} />{/if}
	</div>
	<aside aria-label="Details">
		<Clashes {lab} />
		<div class="panel">
			{#if only}
				{#key `${only.kind} ${only.id}`}<Inspector {lab} item={only} />{/key}
			{:else if editor.selection.size > 1}
				<Selected {lab} />
			{:else}
				<Browser {lab} />
			{/if}
		</div>
	</aside>
</main>

<style>
	main {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 348px;
		min-block-size: 0;
	}

	.stage {
		position: relative;
		display: grid;
		min-block-size: 0;
	}

	aside {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		min-block-size: 0;
		border-inline-start: 1px solid var(--hairline);
		background: var(--surface);
	}

	.panel {
		grid-row: 2;
		overflow-y: auto;
		min-block-size: 0;
	}

	@media (max-width: 800px) {
		main {
			grid-template-columns: none;
			grid-template-rows: minmax(0, 1fr) 42dvh;
		}

		aside {
			border-inline-start: 0;
			border-block-start: 1px solid var(--hairline);
		}
	}
</style>
