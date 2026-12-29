<!--
	@component
	The one bar at a page's foot with what a step or an edit goes on with: how it stands on the left, the
	buttons on the right, the main one last. It stays in sight over the page's end, above the tab bar, and
	keeps clear of it what the keyboard's focus brings into view. Where too little of the page would be
	left beside it (`pinIfRoom`) it stands at the page's end. A page has this or the round button (`Fab`),
	never both.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { overPage } from './overPage.ts';
	import { pinIfRoom } from './pinIfRoom.ts';
	import { roomAtEnd } from './roomAtEnd.ts';

	interface Props {
		/** The buttons, the main one last. */
		actions: Snippet;
		/** How the step stands: a count, a time, what is missing. Without it the buttons take the bar's width. */
		children?: Snippet;
		/** Before it: the button one step back. */
		start?: Snippet;
		/** Over the row, to the bar's edges: a failure, no connection. */
		notice?: Snippet;
		/** Under the row: why the main button can't be pressed yet. */
		hint?: string;
		/**
		 * On phones in the place of the tab bar, which the page hides: at the screen's foot however short
		 * the page is.
		 */
		foot?: boolean;
		/** One button and nothing else: it floats by itself, with no bar round it. */
		alone?: boolean;
		/** What else of a row stays in sight as its control takes the focus. */
		more?: number;
		/** Names the bar as a part of the page, where its buttons don't say enough. */
		label?: string;
	}

	let {
		actions,
		children,
		start,
		notice,
		hint,
		foot = false,
		alone = false,
		more,
		label
	}: Props = $props();

	/** Between the bar and what is under it, as in the style. */
	const GAP = 10;

	let height = $state(0);
</script>

<div
	class={['bar', { foot, alone }]}
	role={label ? 'group' : undefined}
	aria-label={label}
	bind:offsetHeight={height}
	{@attach pinIfRoom(GAP)}
	{@attach roomAtEnd(more)}
	{@attach foot && overPage}
>
	{@render notice?.()}
	<div class="row">
		{@render start?.()}
		{#if children}<div class="state">{@render children()}</div>{/if}
		<div class="actions">{@render actions()}</div>
	</div>
	{#if hint}<p class="hint">{hint}</p>{/if}
</div>
{#if foot}
	<!-- Where the bar is fixed at the screen's foot, this keeps the page's last rows clear of it. -->
	<div class="spacer" style:--bar-h="{height}px"></div>
{/if}

<style>
	.bar {
		--bar-pad: 10px;
		position: sticky;
		inset-block-end: calc(var(--shell-inset-bottom) + 10px);
		z-index: var(--z-sticky);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		border-radius: var(--r-xl);
		background: var(--surface-raised);
		box-shadow: var(--elev-3), var(--inner-light);
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
		padding: var(--bar-pad);
	}

	/* The buttons' corners follow the bar's, an even gap all round. */
	.row :global(.btn) {
		border-radius: calc(var(--r-xl) - var(--bar-pad));
	}

	.alone {
		--bar-pad: 0px;
		background: none;
		box-shadow: none;
	}

	.alone .row :global(.btn) {
		box-shadow: var(--elev-3);
	}

	/* Beside the buttons while it has room for some words there, else over them. */
	.state {
		flex: 999 1 6.5rem;
		min-inline-size: 0;
		padding-inline-start: 6px;
	}

	/* As wide as they are beside the words; alone on a line, or one under the other, as wide as the bar. */
	.actions {
		display: flex;
		flex: 1 0 auto;
		flex-wrap: wrap;
		gap: 8px;
		max-inline-size: 100%;
	}

	.actions > :global(.btn) {
		flex: 1 1 auto;
		max-inline-size: 100%;
	}

	.hint {
		padding: 0 calc(var(--bar-pad) + 6px) var(--bar-pad);
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.spacer {
		display: none;
	}

	@media (width < 600px) {
		.foot {
			position: fixed;
			inset-inline: calc(var(--gutter) + var(--safe-left)) calc(var(--gutter) + var(--safe-right));
		}

		.spacer {
			display: block;
			block-size: var(--bar-h);
		}
	}

	/* Too little of the page would be left in sight (pinIfRoom): it stands at the page's end. */
	.bar:global([data-unpinned]) {
		position: relative;
		inset: auto;
		min-inline-size: 0;
	}

	.bar:global([data-unpinned]) + .spacer {
		display: none;
	}
</style>
