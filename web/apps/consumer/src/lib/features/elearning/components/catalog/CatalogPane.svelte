<script lang="ts">
	import IconBooks from '~icons/ph/books';
	import IconFolder from '~icons/ph/folder-simple';
	import IconFolderOpen from '~icons/ph/folder-open';
	import { formatNumber } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { areaTint } from '../../catalog/areas.ts';
	import type { CatalogLevel, CatalogSearchResult } from '../../catalog/model.ts';
	import { catalogHref } from '../../links.ts';

	interface Props {
		/** The level open beside the pane; undefined while it loads. */
		current: CatalogLevel | undefined;
		/** The search under way, which a sibling carries on in. */
		query?: string;
		/** What the search found: the pane filters it by the areas that hold hits. */
		found?: Pick<CatalogSearchResult, 'total' | 'everywhere' | 'areas'>;
	}

	let { current, query, found }: Props = $props();

	/*
	 * The catalog's pane, as Services' is: the way down from the catalog to the open level, then
	 * the level's siblings, so moving across or up takes one click rather than a trip back.
	 * Each step down indents a little, up to four, so a deep level still leaves its names room.
	 */
	const depth = $derived(current?.ancestors.length ?? 0);
	const indent = (level: number) => Math.min(level, 4);
	/* The areas are the catalog's first level: each wears its own accent, as on its tile. */
	const areas = $derived(depth === 0);
</script>

{#snippet results(from: Pick<CatalogSearchResult, 'total' | 'everywhere' | 'areas'>)}
	{@const listed = from.areas.some((area) => area.key === current?.key)}
	<li>
		<a
			class={['item root', { current: !current }]}
			href={catalogHref(undefined, query)}
			aria-current={current ? undefined : 'page'}
		>
			<span class="mark" aria-hidden="true"><IconBooks /></span>
			<span class="label">{m.elearning_results_everywhere()}</span>
			<span class="count">{formatNumber(from.everywhere)}</span>
		</a>
	</li>
	{#if current && !listed}
		<!-- A folder further down, or an area with loose matches alone. -->
		<li>
			<a class="item current" href={catalogHref(current.key, query)} aria-current="page">
				<span class="mark" aria-hidden="true"><IconFolder /></span>
				<span class="label" lang="it">{current.name}</span>
				<span class="count">{formatNumber(from.total)}</span>
			</a>
		</li>
	{/if}
	{#each from.areas as area (area.key)}
		{@const tint = areaTint(area.name)}
		{@const chosen = area.key === current?.key}
		<li>
			<a
				class={['item', { current: chosen }]}
				href={catalogHref(area.key, query)}
				aria-current={chosen ? 'page' : undefined}
			>
				<span
					class="mark area"
					style:--area-h={tint.hue}
					style:--area-c={tint.chroma}
					aria-hidden="true"
				></span>
				<span class="label" lang="it">{area.name}</span>
				<span class="count">{formatNumber(chosen ? from.total : area.count)}</span>
			</a>
		</li>
	{/each}
{/snippet}

{#snippet way()}
	<li>
		<a class="item root" href={catalogHref()}>
			<span class="mark" aria-hidden="true"><IconBooks /></span>
			<span class="label">{m.elearning_catalog_root()}</span>
		</a>
	</li>
	{#if current === undefined}
		{#each { length: 6 }, index (index)}
			<li class="skeleton" aria-hidden="true">
				<Skeleton height="40px" radius="var(--r-md)" />
			</li>
		{/each}
	{:else}
		{#each current.ancestors as ancestor, index (ancestor.key)}
			<li style:--indent={indent(index + 1)}>
				<a class="item" href={catalogHref(ancestor.key)}>
					<span class="mark" aria-hidden="true"><IconFolderOpen /></span>
					<span class="label">{ancestor.name}</span>
				</a>
			</li>
		{/each}
		{#each current.siblings as sibling (sibling.key)}
			{@const open = sibling.key === current.key}
			{@const tint = areas ? areaTint(sibling.name) : undefined}
			<li style:--indent={indent(depth + 1)}>
				<a
					class={['item', { current: open }]}
					href={catalogHref(sibling.key, query || undefined)}
					aria-current={open ? 'page' : undefined}
				>
					<span
						class={['mark', { area: areas }]}
						style:--area-h={tint?.hue}
						style:--area-c={tint?.chroma}
						aria-hidden="true"
					>
						{#if !areas}<IconFolder />{/if}
					</span>
					<span class="label">{sibling.name}</span>
				</a>
			</li>
		{/each}
	{/if}
{/snippet}

<nav class="nav" aria-label={found ? m.elearning_results_by_area() : m.elearning_catalog_path()}>
	<ul class="items" role="list">
		{#if found}{@render results(found)}{:else}{@render way()}{/if}
	</ul>
</nav>

<style>
	.nav {
		display: grid;
		align-content: start;
	}

	.items {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		padding-inline-start: calc(var(--indent, 0) * 14px);
	}

	.skeleton {
		padding-inline-start: 14px;
	}

	.item {
		display: flex;
		align-items: center;
		gap: 12px;
		min-block-size: 44px;
		padding: 6px 10px 6px 8px;
		border-radius: var(--r-md);
		color: var(--text);
		font: var(--type-ui);
		text-decoration: none;
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	/* Every row but the first: the first shares the centre of the sidebar's MyBicocca row. */
	:global(:where(html[data-pointer='fine'])) li + li .item {
		min-block-size: 40px;
		padding-block: 4px;
	}

	@media (hover: hover) {
		.item:not(.current):hover {
			background: var(--state-hover);
			transition-duration: 0s;
		}
	}

	.item.current {
		background: var(--container);
		color: var(--on-container);
		font-weight: 600;
	}

	.item:focus-visible {
		outline-offset: -2px;
	}

	/* The level's hue, as its rows wear it on the page. */
	.mark {
		display: grid;
		place-items: center;
		flex: none;
		inline-size: 28px;
		block-size: 28px;
		border-radius: var(--r-sm);
		background: light-dark(
			oklch(93% calc(var(--area-c) * 0.4) var(--area-h)),
			oklch(30% calc(var(--area-c) * 0.45) var(--area-h))
		);
		color: light-dark(
			oklch(44% var(--area-c) var(--area-h)),
			oklch(82% calc(var(--area-c) * 0.7) var(--area-h))
		);
	}

	.root .mark {
		background: var(--surface-sunken);
		color: var(--text-muted);
	}

	/* An area is its colour, as its tile is. */
	.mark.area {
		inline-size: 14px;
		block-size: 14px;
		margin-inline: 7px;
		border-radius: 4px;
		background: light-dark(
			oklch(52% var(--area-c) var(--area-h)),
			oklch(72% calc(var(--area-c) * 0.8) var(--area-h))
		);
	}

	.mark :global(svg) {
		inline-size: var(--icon-sm);
		block-size: var(--icon-sm);
	}

	.label {
		flex: 1;
		min-inline-size: 0;
		overflow-wrap: break-word;
	}

	.count {
		flex: none;
		color: var(--text-muted);
		font: var(--type-meta);
		font-variant-numeric: tabular-nums;
	}

	.current .count {
		color: inherit;
	}
</style>
