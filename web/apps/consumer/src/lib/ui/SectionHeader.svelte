<script lang="ts">
	import type { Snippet } from 'svelte';
	import IconArrowRight from '~icons/ph/arrow-right';
	import { internalHref, type Href } from './types.ts';

	interface Props {
		title: string;
		description?: string;
		level?: 2 | 3;
		/** "Vedi tutti" style link on the right. */
		link?: { href: Href; label: string };
		/** Anything else on the right (a filter, a count). */
		actions?: Snippet;
		/** label: small uppercase heading for groups inside a page section. */
		variant?: 'title' | 'label';
		id?: string;
	}

	let { title, description, level = 2, link, actions, variant = 'title', id }: Props = $props();

	const href = $derived(internalHref(link?.href));
</script>

<div class={['section-header', variant]}>
	<div class="titles">
		<svelte:element this={`h${level}`} class="title" {id}>{title}</svelte:element>
		{#if description}<p class="description">{description}</p>{/if}
	</div>
	{#if actions}<div class="actions">{@render actions()}</div>{/if}
	{#if link && href}
		<a class="link" {href}>
			{link.label}
			<IconArrowRight aria-hidden="true" />
		</a>
	{/if}
</div>

<style>
	.section-header {
		display: flex;
		align-items: flex-end;
		flex-wrap: wrap;
		gap: 12px;
	}

	/*
	 * As wide as its longest word to begin with, and then all the room there is: what stands beside it goes
	 * under it only where that word would break ("Syllabus" translated, beside "Espandi tutto", 300 px wide).
	 * No grid: one counts a title that may shrink as no width at all.
	 */
	.titles {
		display: flex;
		flex-direction: column;
		flex: 1 1 auto;
		gap: 2px;
		inline-size: min-content;
		min-inline-size: 0;
	}

	.title {
		min-inline-size: 0;
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
	}

	.label .title {
		color: var(--text-muted);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	/* It may name an e-mail address, longer than a phone is wide. */
	.description {
		color: var(--text-muted);
		font: var(--type-meta);
		overflow-wrap: anywhere;
	}

	.actions {
		display: flex;
		gap: 8px;
	}

	.link {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		flex-shrink: 0;
		padding: 4px 6px;
		margin: -4px -6px;
		border-radius: var(--r-xs);
		color: var(--accent-text);
		font: var(--type-ui-strong);
		text-decoration: none;
	}

	.link :global(svg) {
		inline-size: 16px;
		block-size: 16px;
		transition: transform var(--dur-base) var(--spring-pop);
	}

	@media (hover: hover) {
		.link:hover :global(svg) {
			transform: translateX(3px);
		}
	}

	/* What stands beside the title goes under it. */
	:global(html[data-large-text]) .titles {
		inline-size: auto;
	}

	:global(html[data-large-text]) .actions {
		flex-wrap: wrap;
	}
</style>
