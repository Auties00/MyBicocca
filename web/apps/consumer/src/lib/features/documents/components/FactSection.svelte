<script lang="ts">
	import IconCaretDown from '~icons/ph/caret-down';
	import Facts from '#lib/ui/Facts.svelte';
	import IconChip from '#lib/ui/IconChip.svelte';
	import type { FactSection } from '../factSections.ts';

	interface Props {
		section: FactSection;
		/** 2 under a page's own title, 3 under a pane's heading. */
		level: 2 | 3;
	}

	let { section, level }: Props = $props();

	const headingId = $props.id();
	let open = $state(false);
</script>

{#snippet heading()}
	<IconChip icon={section.icon} tone="accent" size="sm" />
	<span class="title" id={headingId}>{section.title}</span>
{/snippet}

<section class="section" aria-labelledby={headingId}>
	<svelte:element this={`h${level}`}>
		{#if section.folded}
			<button
				type="button"
				class="head toggle"
				aria-expanded={open}
				aria-controls="{headingId}-facts"
				onclick={() => (open = !open)}
			>
				{@render heading()}
				<IconCaretDown class="caret" aria-hidden="true" />
			</button>
		{:else}
			<span class="head">{@render heading()}</span>
		{/if}
	</svelte:element>
	{#if section.folded}
		<!-- Closed, the browser's search still finds a fact, and opens it. -->
		<div
			class="fold"
			id="{headingId}-facts"
			hidden={open ? undefined : 'until-found'}
			onbeforematch={() => (open = true)}
		>
			<Facts items={section.facts} lines />
		</div>
	{:else if section.note !== undefined}
		<p class="note" lang="it">{section.note}</p>
	{:else}
		<Facts items={section.facts} lines />
	{/if}
</section>

<style>
	.section {
		display: grid;
		align-content: start;
		gap: var(--sp-3);
		min-inline-size: 0;
		break-inside: avoid;
	}

	.head {
		display: flex;
		align-items: center;
		gap: 10px;
		padding-inline: 2px;
	}

	.toggle {
		inline-size: 100%;
		min-block-size: 44px;
		padding-block: 4px;
		border: 0;
		border-radius: var(--r-sm);
		background: none;
		color: inherit;
		text-align: start;
		cursor: pointer;
		touch-action: manipulation;
	}

	.toggle:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	@media (hover: hover) {
		.toggle:hover {
			background: var(--state-hover);
		}
	}

	.toggle :global(.caret) {
		inline-size: 18px;
		block-size: 18px;
		margin-inline: auto 6px;
		color: var(--icon-subtle);
		transition: transform var(--dur-base) var(--ease-out);
	}

	.toggle[aria-expanded='true'] :global(.caret) {
		transform: rotate(180deg);
	}

	/* On paper nothing can be opened. */
	@media print {
		.fold[hidden] {
			display: block !important;
			content-visibility: visible !important;
		}

		.toggle :global(.caret) {
			display: none;
		}
	}

	.title {
		min-inline-size: 0;
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
	}

	.note {
		padding: var(--sp-4) var(--sp-5);
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1), var(--inner-light);
		white-space: pre-line;
		overflow-wrap: anywhere;
		text-wrap: pretty;
	}

	@supports (corner-shape: squircle) {
		.note {
			corner-shape: squircle;
			border-radius: calc(var(--r-lg) * 1.5);
		}
	}
</style>
