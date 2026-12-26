<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		/** `ListRow`s. */
		children: Snippet;
		/** Heading shown as the group's first segment. */
		title?: string;
		description?: string;
		level?: 2 | 3 | 4;
		/** sm: a smaller title, for dense lists and lists inside a pane. */
		size?: 'md' | 'sm';
		/** Right side of the header (a link, a count, a badge), centred on the heading. */
		actions?: Snippet;
		/** Accessible name when there is no visible title. */
		label?: string;
		/** Skip rendering work for off-screen rows; use for long lists (≥ 50 rows). */
		lazy?: boolean;
		/**
		 * Where the group is wide, the rows stand apart as cards in as many columns as fit, so a
		 * long list fills a wide page rather than stretching each row across it.
		 */
		columns?: boolean;
	}

	let {
		children,
		title,
		description,
		level = 2,
		size = 'md',
		actions,
		label,
		lazy = false,
		columns = false
	}: Props = $props();

	const headingId = $props.id();
</script>

<section
	class={['group', size, { titled: !!title, lazy, columns }]}
	aria-labelledby={title ? headingId : undefined}
	aria-label={title ? undefined : label}
>
	{#if title}
		<div class="head">
			<div class="heading">
				<svelte:element this={`h${level}`} id={headingId} class="title">{title}</svelte:element>
				{#if description}<p class="description">{description}</p>{/if}
			</div>
			{#if actions}<div class="actions">{@render actions()}</div>{/if}
		</div>
	{/if}
	<ul class="rows" role="list">
		{@render children()}
	</ul>
</section>

<style>
	.group {
		--outer: var(--r-lg);
		--inner: var(--r-2xs);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 2px;
		container-type: inline-size;
	}

	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 18px 16px 14px;
		border-radius: var(--outer) var(--outer) var(--inner) var(--inner);
		background: var(--row-fill, var(--surface));
		box-shadow: var(--inner-light);
	}

	.heading {
		min-inline-size: 0;
	}

	.title {
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
	}

	.sm .head {
		padding: 14px 16px 10px;
	}

	.sm .title {
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
	}

	.description {
		margin-block-start: 2px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.actions {
		display: flex;
		align-items: center;
		flex: none;
		gap: 8px;
	}

	.rows {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.rows > :global(li) {
		border-radius: var(--inner);
	}

	.group:not(.titled) .rows > :global(li:first-child) {
		border-start-start-radius: var(--outer);
		border-start-end-radius: var(--outer);
	}

	.rows > :global(li:last-child) {
		border-end-start-radius: var(--outer);
		border-end-end-radius: var(--outer);
	}

	@container (width >= 680px) {
		.columns .rows {
			grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
			gap: var(--sp-2);
		}

		.columns .rows > :global(li) {
			border-radius: var(--outer);
		}

		/* The cards' heading stands over them, not as the first of them. */
		.columns .head {
			padding-inline: 4px;
			background: none;
			box-shadow: none;
		}
	}

	/* The actions go under the heading once it would hold few words beside them. */
	:global(html[data-large-text]) .head {
		flex-wrap: wrap;
	}

	:global(html[data-large-text]) .heading {
		flex: 1 1 min(8rem, 100%);
	}

	:global(html[data-large-text]) .actions {
		flex: 0 1 auto;
	}

	/* Nor beside "Completato" on a phone's page zoomed to 200%, where "anno" broke. */
	@media (width < 280px) {
		.head {
			flex-wrap: wrap;
		}

		.heading {
			flex: 1 1 min(8rem, 100%);
		}

		.actions {
			flex: 0 1 auto;
		}
	}

	.lazy .rows > :global(li) {
		content-visibility: auto;
		contain-intrinsic-block-size: auto 64px;
	}
</style>
