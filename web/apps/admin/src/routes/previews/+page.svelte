<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Every component's `preview` snippet; only served by `vite dev`. */
	const modules = import.meta.env.DEV
		? import.meta.glob<{ preview?: Snippet }>('/src/lib/**/*.svelte', { eager: true })
		: {};
	const shown = Object.entries(modules).filter(([, m]) => m.preview);
</script>

<svelte:head><title>Previews</title></svelte:head>

<main>
	{#each shown as [path, { preview }] (path)}
		<section>
			<h2>{path.replace(/^.*\/|\.svelte$/g, '')}</h2>
			{@render preview!()}
		</section>
	{/each}
</main>

<style>
	main {
		display: grid;
		gap: 40px;
		padding: 24px;
		background: var(--surface);
	}

	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 12px;
	}

	h2 {
		color: var(--text-muted);
		font: var(--type-ui-strong);
	}
</style>
