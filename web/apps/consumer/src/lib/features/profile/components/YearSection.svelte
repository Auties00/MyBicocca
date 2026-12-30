<script lang="ts">
	import type { Snippet } from 'svelte';
	import IconCaretDown from '~icons/ph/caret-down';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import Pieces from '#lib/ui/Pieces.svelte';

	interface Props {
		title: string;
		facts: readonly string[];
		/** At the end of the heading: a badge for a year that is done. */
		badge?: Snippet;
		/** One column of many rows: the year opens and closes. Otherwise it is a plain group. */
		folds?: boolean;
		open?: boolean;
		/** `ListRow`s. */
		children: Snippet;
	}

	let { title, facts, badge, folds = false, open = $bindable(true), children }: Props = $props();

	const id = $props.id();
</script>

{#if folds}
	<!-- The heading holds the toggle, as in a course's contents: heading navigation finds every year. -->
	<section class={['year', { open }]} aria-labelledby="{id}-title">
		<h2 class="heading">
			<button
				type="button"
				class="toggle"
				aria-expanded={open}
				aria-controls="{id}-rows"
				onclick={() => (open = !open)}
			>
				<span class="words">
					<span class="titles">
						<span class="title" id="{id}-title">{title}</span>
						<span class="facts"><Pieces parts={facts} /></span>
					</span>
					{#if badge}<span class="badge">{@render badge()}</span>{/if}
				</span>
				<IconCaretDown class="caret" aria-hidden="true" />
			</button>
		</h2>
		<!-- Closed, the rows stay findable: the browser's search opens the year of a match. -->
		<div
			class="body"
			id="{id}-rows"
			hidden={open ? undefined : 'until-found'}
			onbeforematch={() => (open = true)}
		>
			<ul class="rows" role="list">{@render children()}</ul>
		</div>
	</section>
{:else}
	<ListGroup {title} description={facts} actions={badge}>{@render children()}</ListGroup>
{/if}

<style>
	/* A ListGroup whose heading is a button: the same corners, colours and room. */
	.year {
		min-inline-size: 0;
		container-type: inline-size;
	}

	.heading {
		margin: 0;
		font: inherit;
	}

	.toggle {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
		inline-size: 100%;
		padding: 14px 16px;
		border: 0;
		border-radius: var(--r-lg);
		background: var(--row-fill, var(--surface));
		box-shadow: var(--inner-light);
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
		transition: background-color var(--dur-fast) var(--ease-out);
		touch-action: manipulation;
		-webkit-tap-highlight-color: transparent;
	}

	.open .toggle {
		border-end-start-radius: var(--r-2xs);
		border-end-end-radius: var(--r-2xs);
	}

	@media (hover: hover) {
		.toggle:hover {
			background: var(--surface-hover);
			transition-duration: 0s;
		}
	}

	.toggle:focus-visible {
		outline-offset: -2px;
	}

	/* The badge goes under the name where beside it the name would hold few words. */
	.words {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
		min-inline-size: 0;
	}

	.titles {
		display: grid;
		flex: 1 1 min(8rem, 100%);
		gap: 2px;
		min-inline-size: 0;
	}

	.title {
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
	}

	.facts {
		color: var(--text-muted);
		font: var(--type-meta);
		font-variant-numeric: tabular-nums;
	}

	.badge {
		display: inline-flex;
		flex: 0 1 auto;
	}

	/* In the middle of the rows' arrows, which are 18 px wide and 4 px out of their padding. */
	.toggle :global(.caret) {
		inline-size: var(--icon);
		block-size: var(--icon);
		margin-inline-end: -5px;
		color: var(--text-muted);
		transition: transform var(--dur-spring) var(--spring-standard);
	}

	.open .toggle :global(.caret) {
		transform: rotate(180deg);
	}

	.rows {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 2px;
		margin: 0;
		padding: 2px 0 0;
		list-style: none;
	}

	.rows > :global(li) {
		border-radius: var(--r-2xs);
	}

	.rows > :global(li:last-child) {
		border-end-start-radius: var(--r-lg);
		border-end-end-radius: var(--r-lg);
	}

	/* Opening, the rows settle in from under the heading; closing is instant. */
	.open .rows {
		animation: rows-in var(--dur-base) var(--ease-out);
	}

	@keyframes rows-in {
		from {
			opacity: 0;
			transform: translateY(-6px);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.toggle :global(.caret) {
			transition: none;
		}

		.open .rows {
			animation: none;
		}
	}

	/* Paper has nothing to press: it gets every year. */
	@media print {
		.body {
			display: block !important;
			content-visibility: visible !important;
		}

		.toggle :global(.caret) {
			display: none;
		}
	}
</style>
