<script lang="ts">
	import type { Snippet } from 'svelte';
	import Pieces from './Pieces.svelte';

	interface Props {
		/** `ListRow`s. */
		children: Snippet;
		/** Heading shown as the group's first segment. */
		title?: string;
		/** A list of facts has a dot between them, and breaks its line there. */
		description?: string | readonly string[];
		level?: 2 | 3 | 4;
		/** sm: a smaller title, for dense lists and lists inside a pane. */
		size?: 'md' | 'sm';
		/** Right side of the header (a link, a count, a badge), centred on the heading. */
		actions?: Snippet;
		/** Accessible name when there is no visible title. */
		label?: string;
		/** A line under the rows, on the edge of their text: what holds for all of them. */
		note?: string | Snippet;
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
		note,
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
	<div class="body">
		{#if title}
			<div class="head">
				<div class="heading">
					<svelte:element this={`h${level}`} id={headingId} class="title">{title}</svelte:element>
					{#if description?.length}
						<p class="description">
							<Pieces parts={description} />
						</p>
					{/if}
				</div>
				{#if actions}<div class="actions">{@render actions()}</div>{/if}
			</div>
		{/if}
		<ul class="rows" role="list">
			{@render children()}
		</ul>
	</div>
	{#if note}
		<div class="note">
			{#if typeof note === 'string'}<p>{note}</p>{:else}{@render note()}{/if}
		</div>
	{/if}
</section>

<style>
	.group {
		--outer: var(--r-lg);
		--inner: var(--group-corner, var(--r-2xs));
		container-type: inline-size;
	}

	/*
	 * Chrome and Edge 118 and 119 (known as in media.ts' panesSplit) freeze for good where rows, group and
	 * pane are containers in one another and the window changes. Only the columns ask how wide the group is.
	 */
	@supports (transform-box: content-box) and (not (mask-mode: alpha)) {
		.group:not(.columns) {
			container-type: normal;
		}
	}

	/*
	 * The page shows between the rows. On a page with a picture of its own (the first start's) the group
	 * is one solid card instead: --group-seam fills between the rows, --group-line is how wide, and
	 * --group-lift is the card's shadow.
	 */
	.body {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--group-line, 2px);
		border-radius: var(--outer);
		background: var(--group-seam, none);
		box-shadow: var(--group-lift, none);
	}

	/* The actions go under the heading once it would hold few words beside them. */
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 12px;
		padding: 18px 16px 14px;
		border-radius: var(--outer) var(--outer) var(--inner) var(--inner);
		background: var(--row-fill, var(--surface));
		box-shadow: var(--inner-light);
	}

	.heading {
		flex: 1 1 min(8rem, 100%);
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
		flex: 0 1 auto;
		gap: 8px;
	}

	.rows {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--group-line, 2px);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.note {
		margin-block-start: 12px;
		padding-inline: 16px;
		color: var(--text-muted);
		font: var(--type-meta);
		letter-spacing: var(--track-meta);
		text-wrap: pretty;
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

	@container (width >= 620px) {
		.columns .body {
			background: none;
			box-shadow: none;
		}

		.columns .rows {
			grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
			gap: var(--sp-3);
			/* A name whole in one wide row stays whole in half of it. */
			--row-title-lines: none;
		}

		/* A card beside a taller one is as tall, its contents in its middle, and all of it is pressed. */
		.columns .rows > :global(li) {
			display: grid;
			grid-auto-columns: minmax(0, 1fr);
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

	.lazy .rows > :global(li) {
		content-visibility: auto;
		contain-intrinsic-block-size: auto 64px;
	}
</style>
