<!-- One kind of dish where the page has one column: its name opens and closes it, and stays in sight over its dishes. -->
<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import IconCaretDown from '~icons/ph/caret-down';

	interface Props {
		title: string;
		count: number;
		open: boolean;
		/** `DishRow`s. */
		children: Snippet;
	}

	let { title, count, open = $bindable(), children }: Props = $props();

	const id = $props.id();
	let section = $state<HTMLElement>();
	let head = $state<HTMLElement>();

	/* Closed from far down its dishes, its name stays where it was pressed. */
	async function toggle() {
		open = !open;
		if (open) return;
		await tick();
		if (!section || !head) return;
		const behind =
			section.getBoundingClientRect().top - (parseFloat(getComputedStyle(head).top) || 0);
		if (behind < 0) window.scrollBy({ top: behind, behavior: 'instant' });
	}
</script>

<section class={['fold', { open }]} aria-labelledby="{id}-title" bind:this={section}>
	<h2 class="head" bind:this={head}>
		<button
			type="button"
			class="toggle"
			aria-expanded={open}
			aria-controls="{id}-dishes"
			onclick={toggle}
		>
			<span class="title" id="{id}-title">{title}</span>
			<span class="count">{count}</span>
			<IconCaretDown class="chevron" aria-hidden="true" />
		</button>
	</h2>
	<!-- Closed, its dishes stay findable: the browser's find opens it on a match. -->
	<div
		id="{id}-dishes"
		hidden={open ? undefined : 'until-found'}
		onbeforematch={() => (open = true)}
	>
		<ul class="rows" role="list">
			{@render children()}
		</ul>
	</div>
</section>

<style>
	.head {
		position: sticky;
		inset-block-start: var(--shell-inset-top);
		z-index: 1;
		margin: 0;
		font: inherit;
	}

	/* Pinned, the dishes pass behind it, and not in sight round its corners. */
	.open .head {
		background: var(--bg);
	}

	.toggle {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto auto;
		align-items: center;
		gap: 12px;
		inline-size: 100%;
		min-block-size: 52px;
		padding: 12px 16px;
		border: 0;
		border-radius: var(--r-2xs);
		background: var(--surface);
		box-shadow: var(--inner-light);
		color: var(--text);
		text-align: start;
		cursor: pointer;
		touch-action: manipulation;
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	.toggle:focus-visible {
		outline-offset: -2px;
	}

	@media (hover: hover) {
		.toggle:hover {
			background: var(--surface-hover);
			transition-duration: 0s;
		}
	}

	:global(li:first-child) > .fold .toggle {
		border-start-start-radius: var(--r-lg);
		border-start-end-radius: var(--r-lg);
	}

	:global(li:last-child) > .fold:not(.open) .toggle {
		border-end-start-radius: var(--r-lg);
		border-end-end-radius: var(--r-lg);
	}

	.title {
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
		overflow-wrap: anywhere;
	}

	.count {
		color: var(--text-muted);
		font: var(--type-ui);
		font-variant-numeric: tabular-nums;
	}

	.toggle :global(.chevron) {
		inline-size: var(--icon);
		block-size: var(--icon);
		color: var(--text-muted);
		transition: transform var(--dur-spring) var(--spring-standard);
	}

	.open .toggle :global(.chevron) {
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

	/* Opening, the dishes settle in from under the name; closing is instant. */
	.open .rows {
		animation: dishes-in var(--dur-base) var(--ease-out);
	}

	@keyframes dishes-in {
		from {
			opacity: 0;
			transform: translateY(-6px);
		}
	}

	.rows > :global(li) {
		border-radius: var(--r-2xs);
	}

	:global(li:last-child) > .fold .rows > :global(li:last-child) {
		border-end-start-radius: var(--r-lg);
		border-end-end-radius: var(--r-lg);
	}

	/* A dish the keyboard goes back up to stops under the name, not behind it. */
	.rows :global(button) {
		scroll-margin-block-start: 64px;
	}

	@media (prefers-reduced-motion: reduce) {
		.toggle,
		.toggle :global(.chevron) {
			transition: none;
		}

		.open .rows {
			animation: none;
		}
	}
</style>
