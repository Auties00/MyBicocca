<!-- One block of the CoffeecApp page: a heading, its actions on the right, then the content. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		/** Anchor for links into the page (`#top-up`), and the heading's id prefix. */
		id: string;
		title: string;
		description?: string;
		/** The heading as a small label, for a panel whose content is its own headline (the balance). */
		eyebrow?: boolean;
		/** The balance's tint, which marks the panel the page is about. */
		hero?: boolean;
		actions?: Snippet;
		children: Snippet;
	}

	let {
		id,
		title,
		description,
		eyebrow = false,
		hero = false,
		actions,
		children
	}: Props = $props();
</script>

<section class={['panel', { hero }]} {id} aria-labelledby="{id}-title">
	<div class="heading">
		<div class="line">
			<h2 class={{ eyebrow }} id="{id}-title">{title}</h2>
			{#if actions}<div class="actions">{@render actions()}</div>{/if}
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

	h2.eyebrow {
		color: var(--text-muted);
		font: var(--type-overline);
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}
</style>
