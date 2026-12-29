<script lang="ts">
	import type { Snippet } from 'svelte';
	import { getPageChrome, hasPageChrome } from './pageChrome.svelte.ts';

	interface Props {
		children: Snippet;
		/**
		 * reading ≈ 720 px (detail pages, forms, settings); dashboard ≈ 1200 px (hubs, grids);
		 * full = edge to edge (calendar, map, list-detail).
		 */
		width?: 'reading' | 'dashboard' | 'full';
		/** Removes the side gutters too (full-bleed canvases such as the map). */
		bleed?: boolean;
		/**
		 * `true`: no padding for the phone tab bar; the page takes the height left under the top bar
		 * (`100dvh` less `--fill-top`), scrolls inside itself and keeps clear of the bar with
		 * `--shell-inset-bottom` (calendar).
		 * `'viewport'`: the whole viewport, under the floating bars on phones too, with no shell padding
		 * and no scrollbar gutter (map); floating UI keeps clear with `--shell-inset-top` and
		 * `--shell-inset-bottom`.
		 */
		fill?: boolean | 'viewport';
		/** `false`: a focused flow (editor, multi-step form) hides the phone tab bar; the top bar and Back stay. */
		tabBar?: boolean;
		/** A navigation that changes only the search params (`?open=…`) moves focus to the heading too. */
		focusOnQuery?: boolean;
	}

	let {
		children,
		width = 'dashboard',
		bleed = false,
		fill = false,
		tabBar = true,
		focusOnQuery = false
	}: Props = $props();

	const chrome = hasPageChrome() ? getPageChrome() : undefined;

	$effect(() => {
		if (!tabBar) return chrome?.holdTabBarHidden();
	});
	$effect(() => {
		if (fill) return chrome?.holdFill(fill === 'viewport' ? 'viewport' : 'page');
	});
</script>

<div
	class={['page', width, { bleed, fill: fill !== false }]}
	data-page-fill={fill === false ? undefined : fill === true ? '' : fill}
	data-focus-on-query={focusOnQuery || undefined}
>
	{@render children()}
</div>

<style>
	.page {
		--page-gap: var(--sp-6);
		display: flex;
		flex-direction: column;
		gap: var(--page-gap);
		inline-size: 100%;
		max-inline-size: calc(var(--max) + 2 * var(--gutter));
		margin-inline: auto;
		padding: var(--page-padding-top) var(--gutter) var(--sp-9);
		container: page / inline-size;
	}

	@media (width >= 1024px) {
		.page {
			--page-gap: var(--sp-7);
		}
	}

	/* Starts where a dashboard page's content starts, so titles keep one left edge across pages. */
	.reading {
		--max: var(--w-reading);
		margin-inline: max(0px, (100% - var(--w-dashboard)) / 2 - var(--gutter)) auto;
	}

	.dashboard {
		--max: var(--w-dashboard);
	}

	.full {
		--max: 100vw;
	}

	.bleed {
		padding: 0;
		gap: 0;
	}

	/* As high as what it holds, which takes the window's height itself (AppShell). */
	.fill {
		flex: none;
	}

	/*
	 * Firefox 115 loses the end of a long page on paper where this container goes over several sheets
	 * (the Libretto's last courses, a quiz review's last question); 128 prints it all. From 125 on it
	 * knows `content-visibility`.
	 */
	@media print {
		@supports (-moz-appearance: none) and (not (content-visibility: auto)) {
			.page {
				container-type: normal;
			}
		}
	}
</style>
