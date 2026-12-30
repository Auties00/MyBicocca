<!-- One block of the CoffeecApp page: a heading, its actions on the right, then the content. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		/** Anchor for links into the page (`#top-up`), and the heading's id prefix. */
		id: string;
		title: string;
		description?: string;
		/** The balance's tint, which marks the panel the page is about. */
		hero?: boolean;
		/** The page's own title already names it. */
		alone?: boolean;
		actions?: Snippet;
		children: Snippet;
	}

	let { id, title, description, hero = false, alone = false, actions, children }: Props = $props();
</script>

<section class={['panel', { hero }]} {id} aria-labelledby="{id}-title">
	<div class={['heading', { 'sr-only': alone }]}>
		<div class="line">
			<h2 id="{id}-title">{title}</h2>
			{#if actions && !alone}<div class="actions">{@render actions()}</div>{/if}
		</div>
		{#if description}<p>{description}</p>{/if}
	</div>
	{@render children()}
</section>

<style>
	.panel {
		display: grid;
		gap: var(--sp-3);
		min-inline-size: 0;
		padding: var(--sp-5);
		border: 1px solid var(--hairline);
		border-radius: var(--r-lg);
		background: var(--surface-raised);
		scroll-margin-block-start: var(--sp-6);
	}

	.hero {
		background:
			radial-gradient(120% 140% at 100% 0%, var(--container) 0%, transparent 60%),
			var(--surface-raised);
	}

	.heading {
		display: grid;
		gap: var(--sp-1);
		min-inline-size: 0;
	}

	.line {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-3);
	}

	/* On the heading's middle; taller than it, they reach into the space around it and make no line higher. */
	.actions {
		display: flex;
		flex: none;
		gap: var(--sp-1);
		margin-block: calc(var(--control-h) / -2);
	}

	h2,
	p {
		margin: 0;
	}

	h2 {
		min-inline-size: 0;
		font: var(--type-title-s);
	}

	p {
		color: var(--text-muted);
	}
</style>
