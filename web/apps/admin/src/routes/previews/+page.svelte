<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import Tooltip from '#lib/ui/Tooltip.svelte';
	import '#lib/ui/theme.css';

	/** Every component's `preview` snippet; only served by `vite dev`. */
	const modules = import.meta.env.DEV
		? import.meta.glob<{ preview?: Snippet }>('/src/lib/**/*.svelte', { eager: true })
		: {};
	const all = Object.entries(modules)
		.filter(([, m]) => m.preview)
		.map(([path, m]) => [path.replace(/^.*\/|\.svelte$/g, ''), m.preview!] as const);

	/** `/previews#Inspector` shows that one alone. */
	const only = $derived(page.url.hash === '#all' ? '' : page.url.hash.slice(1));
	const shown = $derived(all.filter(([name]) => !only || name === only));
</script>

<svelte:head><title>Previews</title></svelte:head>

<main class="lab-theme">
	<nav aria-label="Previews">
		<a href="#all" aria-current={only ? undefined : 'true'}>All</a>
		{#each all as [name] (name)}
			<a href="#{name}" aria-current={only === name ? 'true' : undefined}>{name}</a>
		{/each}
	</nav>
	{#each shown as [name, preview] (name)}
		<section>
			<h2>{name}</h2>
			{@render preview()}
		</section>
	{/each}
	<Tooltip />
</main>

<style>
	main {
		display: grid;
		align-content: start;
		gap: 40px;
		min-block-size: 100dvh;
		padding: 24px;
		background: var(--surface);
	}

	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 14px;
	}

	a[aria-current] {
		color: var(--text);
		text-decoration: none;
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
