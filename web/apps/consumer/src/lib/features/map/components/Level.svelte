<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import Banner from '#lib/ui/Banner.svelte';
	import { getMapView } from '../view.svelte.ts';
	import { getSheetHead, hasSheetHead } from './sheetHead.ts';

	interface Props {
		/**
		 * The level's place: `directory`, or the id of the building or room it shows. Its scroll is
		 * given back when the user comes up to it again.
		 */
		key: string;
		/** Stays in view: on phones it is what the lowered sheet shows. */
		head: Snippet;
		children: Snippet;
		/** Names the level for page transitions; one level on screen at a time takes it. */
		transition?: boolean;
		/** The panel beside it shows what was opened from it: it stays where the user had scrolled it. */
		beside?: boolean;
		/** In the first panel, or the only one: why no map shows is said here. */
		first?: boolean;
	}

	let { key, head, children, transition = true, beside = false, first = true }: Props = $props();

	const view = getMapView();
	/* Only the level in the phone sheet measures its head, for the sheet's lowered height. */
	const measureHead = hasSheetHead() ? getSheetHead() : undefined;

	/*
	 * The offset is followed as it scrolls: by the time the level is torn down its element has
	 * left the page and reads 0. A new level starts at the top, so nothing is read (and no layout
	 * forced) as it mounts.
	 */
	const keepScroll: Attachment<HTMLElement> = (node) => {
		// In a low window the level scrolls instead of its body (MapSheet): one of the two is at 0.
		const both = [node, node.querySelector('[data-level-body]')!];
		const restored = view.scrollToRestore(key, beside);
		if (restored !== undefined) for (const one of both) one.scrollTop = restored;
		let top = restored ?? 0;
		const track = () => (top = Math.max(...both.map((one) => one.scrollTop)));
		node.addEventListener('scroll', track, { capture: true, passive: true });
		return () => {
			node.removeEventListener('scroll', track, { capture: true });
			view.rememberScroll(key, top);
		};
	};
</script>

<div
	class="level"
	data-level
	data-tab-scroll="map-level-{key}"
	data-vt-page={transition ? '' : undefined}
	{@attach keepScroll}
>
	<div class="head" data-level-head {@attach measureHead}>
		{@render head()}
	</div>
	<!-- A room has no link to land on: the keyboard scrolls the body itself. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		class={['body', { scrollable: view.scrollable }]}
		tabindex={view.scrollable ? 0 : undefined}
		data-level-body
		data-tab-scroll="map-{key}"
	>
		<div class="content">
			{#if view.notice && first}
				<!-- Shown only: MapView says it to a screen reader, once and not at every level. -->
				<div class="notice"><Banner tone="warning" message={view.notice} /></div>
			{/if}
			{@render children()}
		</div>
	</div>
</div>

<style>
	.level {
		display: flex;
		flex-direction: column;
		min-block-size: 0;
		block-size: 100%;
		container: level / inline-size;
		timeline-scope: --level-body;
	}

	.head {
		position: relative;
		z-index: 1;
		flex: none;
		padding: var(--sp-2) var(--sp-4) var(--sp-3);
	}

	/* A hairline under the head once the body has scrolled under it. */
	.head::after {
		content: '';
		position: absolute;
		inset: auto 0 0;
		block-size: 1px;
		background: var(--hairline);
		opacity: 0;
		pointer-events: none;
	}

	@supports (animation-timeline: scroll()) {
		.head::after {
			animation: hairline linear both;
			animation-timeline: --level-body;
			animation-range: 0 16px;
		}
	}

	@keyframes hairline {
		to {
			opacity: 1;
		}
	}

	.body {
		flex: 1;
		min-block-size: 0;
		opacity: var(--level-body-opacity, 1);
		transition: opacity var(--dur-base) var(--ease-out);
		padding: 0 var(--sp-4) var(--level-end, var(--sp-4));
		overflow: hidden;
		overscroll-behavior: contain;
		scroll-timeline: --level-body block;
		scrollbar-gutter: stable;
		scrollbar-width: thin;
	}

	.scrollable {
		overflow-y: auto;
	}

	.notice {
		padding-block-end: var(--sp-2);
	}

	/* As wide as the head: the scrollbar's room comes out of the margin at the end, not on top of it. */
	@supports (inline-size: 1cqi) {
		.body {
			padding-inline-end: 0;
		}

		.content {
			inline-size: calc(100cqi - 2 * var(--sp-4));
		}
	}
</style>
