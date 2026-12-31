<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import '#lib/ui/theme.css';
	import Brand from '#lib/ui/Brand.svelte';

	const lost = $derived(page.status === 404);
</script>

<svelte:head
	><title>{lost ? 'No such page' : 'Something broke'} · MyBicocca Admin</title></svelte:head
>

<main class="lab-theme" data-page-fill="viewport">
	<Brand />
	<h1>{lost ? 'There is no page here' : 'This page stopped working'}</h1>
	<p>
		{lost
			? 'The address may be mistyped, or the page has moved.'
			: 'Load it again. If it stops again, tell whoever looks after this site.'}
	</p>
	<!-- A full load, as a page that broke may still be in the way. -->
	<a href={resolve('/(site)')} data-sveltekit-reload>Go home</a>
</main>

<style>
	main {
		display: grid;
		justify-items: center;
		align-content: center;
		gap: 10px;
		min-block-size: 100dvh;
		padding: 24px;
		text-align: center;
	}

	h1 {
		margin-block-start: 22px;
		font: var(--type-title-l);
	}

	p {
		color: var(--text-muted);
	}

	a {
		margin-block-start: 14px;
		padding: 9px 18px;
		border-radius: 12px;
		background: var(--accent);
		color: var(--on-accent);
		font: var(--type-ui-strong);
		text-decoration: none;
	}

	a:hover {
		background: var(--accent-hover);
	}
</style>
