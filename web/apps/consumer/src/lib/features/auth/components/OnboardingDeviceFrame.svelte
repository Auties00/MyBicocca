<script lang="ts">
	import type { Snippet } from 'svelte';
	import { nativeInert } from '#lib/polyfills.ts';
	import { compact, expanded } from '#lib/ui/media.ts';
	import type { PreviewShellClass } from './preview/PreviewAppShell.svelte';

	interface Props {
		children: Snippet<[PreviewShellClass]>;
	}

	let { children }: Props = $props();

	const shellClass = $derived<PreviewShellClass>(
		compact.current ? 'compact' : expanded.current ? 'expanded' : 'medium'
	);

	const FOCUSABLE =
		'a[href], area[href], button, input, select, textarea, iframe, summary, [tabindex], [contenteditable]';

	let stageWidth = $state(0);
	let stageHeight = $state(0);

	function observeStage(node: HTMLElement) {
		const update = () => {
			stageWidth = node.clientWidth;
			stageHeight = node.clientHeight;
		};
		const observer = new ResizeObserver(update);
		observer.observe(node);
		update();
		return () => observer.disconnect();
	}

	/*
	 * Chrome before 102 has no inert of its own: there the preview's links and buttons would still
	 * take the focus, out of sight in a part hidden from assistive technology. They are taken out of
	 * the tab order instead, as the preview renders them.
	 */
	function unfocusable(node: HTMLElement) {
		const take = () => {
			for (const element of node.querySelectorAll<HTMLElement>(FOCUSABLE)) {
				if (element.tabIndex !== -1) element.tabIndex = -1;
			}
		};
		take();
		const observer = new MutationObserver(take);
		observer.observe(node, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ['tabindex', 'href']
		});
		return () => observer.disconnect();
	}

	function clamp(value: number, min: number, max: number): number {
		return Math.min(max, Math.max(min, value));
	}

	/*
	 * Native virtual app resolutions matched 1:1 to each real breakpoint class, with height
	 * adapting smoothly to the showcase stage's aspect ratio so every viewport fills cleanly:
	 * - compact (< 600px): phone width 390px (TopBar + content + floating TabBar).
	 * - medium (600–1023px): tablet width 820px (80px rail + tablet container layouts).
	 * - expanded (>= 1024px): desktop width 1280px (256px sidebar + full desktop grids).
	 */
	const virtualSize = $derived.by(() => {
		const ratio = stageWidth > 0 && stageHeight > 0 ? stageHeight / stageWidth : null;
		switch (shellClass) {
			case 'compact': {
				const width = 390;
				const height = ratio ? clamp(Math.round(width * ratio), 520, 680) : 580;
				return { width, height };
			}
			case 'medium': {
				const width = 820;
				const height = ratio ? clamp(Math.round(width * ratio), 620, 950) : 820;
				return { width, height };
			}
			case 'expanded': {
				const width = 1280;
				const height = ratio ? clamp(Math.round(width * ratio), 820, 980) : 920;
				return { width, height };
			}
		}
	});

	const scale = $derived.by(() => {
		if (stageWidth <= 0) return 0.5;
		const byWidth = stageWidth / virtualSize.width;
		const byHeight = stageHeight > 0 ? stageHeight / virtualSize.height : byWidth;
		return Math.min(1, byWidth, byHeight);
	});

	const frameWidth = $derived(Math.round(virtualSize.width * scale));
	const frameHeight = $derived(Math.round(virtualSize.height * scale));
</script>

<!--
	Scaled Virtual Viewport: renders the real web app Svelte UI at its exact native resolution
	for the current screen class so every @media and @container query matches the real app.
-->
<div class={['preview-shell', shellClass]} {@attach observeStage} aria-hidden="true">
	<div class="viewport" style:inline-size="{frameWidth}px" style:block-size="{frameHeight}px">
		<div
			class="virtual-canvas"
			inert
			{@attach nativeInert ? undefined : unfocusable}
			style:inline-size="{virtualSize.width}px"
			style:block-size="{virtualSize.height}px"
			style:transform="scale({scale})"
		>
			{@render children(shellClass)}
		</div>
	</div>
</div>

<style>
	.preview-shell {
		display: grid;
		place-items: center;
		inline-size: 100%;
		block-size: 100%;
		min-inline-size: 0;
		min-block-size: 0;
	}

	.viewport {
		position: relative;
		overflow: hidden;
		border-radius: var(--r-lg);
		background: var(--bg);
		color: var(--text);
		box-shadow:
			var(--elev-3),
			0 0 0 1px var(--hairline-strong);
		user-select: none;
		pointer-events: none;
	}

	.compact .viewport {
		border-radius: 22px;
		box-shadow:
			var(--elev-2),
			0 0 0 1px var(--hairline-strong);
	}

	.virtual-canvas {
		position: absolute;
		inset-block-start: 0;
		inset-inline-start: 0;
		transform-origin: top left;
		background: var(--bg);
		color: var(--text);
		overflow: hidden;
		will-change: transform;
	}
</style>
