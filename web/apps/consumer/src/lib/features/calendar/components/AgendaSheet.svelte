<script lang="ts">
	import type { Snippet } from 'svelte';
	import { on } from 'svelte/events';
	import { m } from '#lib/paraglide/messages.js';
	import { haptics } from '#lib/ui/haptics.svelte.ts';
	import type { TextPlace } from '#lib/ui/labelRoom.ts';
	import { overPage } from '#lib/ui/overPage.ts';
	import { barsUnpinned, onBarsUnpinned } from '#lib/ui/shellBars.ts';
	import { agendaDrag } from './agendaDrag.ts';
	import { openHeight } from './agendaHeight.ts';

	interface Props {
		/** Height of the collapsed sheet, in px: the room left under the month grid. */
		collapsed: number;
		/** 0 collapsed … 1 expanded; the page fades the Today button with it. */
		progress?: number;
		/** Where the agenda's heading stands in the window while the sheet is collapsed. */
		heading?: TextPlace;
		children: Snippet<[expanded: boolean]>;
	}

	let { collapsed, progress = $bindable(0), heading = $bindable(), children }: Props = $props();

	let viewport = $state(800);
	/** The room the open sheet leaves above it for the top bar, and what is under it, in px. */
	let above = $state(0);
	let under = $state(0);
	let dragging = $state(false);
	let sheet = $state<HTMLElement>();

	const expandedHeight = $derived(openHeight(viewport, above, under));
	const low = $derived(Math.min(collapsed, expandedHeight - 40));
	const travel = $derived(Math.max(1, expandedHeight - low));
	const expanded = $derived(progress === 1);

	function settle(target: 0 | 1) {
		if (target !== progress && (target === 0 || target === 1)) haptics.feather();
		progress = target;
	}

	function measure(presence: HTMLElement) {
		const update = () => {
			viewport = window.innerHeight;
			// In px, as the browser resolves the styles below: a safe area has no other way to be read.
			const { scrollMarginTop, bottom } = getComputedStyle(presence);
			above = parseFloat(scrollMarginTop) || 0;
			under = parseFloat(bottom) || 0;
		};
		/* In a window too low for the shell's bars it stands in the page, collapsed: nothing opens it. */
		const inPage = () => {
			update();
			if (!barsUnpinned()) return;
			dragging = false;
			progress = 0;
		};
		inPage();
		const offs = [on(window, 'resize', update), onBarsUnpinned(inPage)];
		return () => offs.forEach((off) => off());
	}

	/** The heading in the sheet, in px from the sheet's top. */
	let head = $state.raw<TextPlace>();

	function measureHead(content: HTMLElement) {
		const element = content.querySelector('[data-sheet-heading]');
		if (!element) return;
		const observer = new ResizeObserver(() => {
			const box = element.getBoundingClientRect();
			const top = (sheet?.getBoundingClientRect().top ?? 0) - content.scrollTop;
			head = { end: box.right, top: box.top - top, bottom: box.bottom - top };
		});
		observer.observe(element);
		observer.observe(content);
		return () => observer.disconnect();
	}

	$effect(() => {
		const top = viewport - under - low;
		heading = head && { end: head.end, top: top + head.top, bottom: top + head.bottom };
	});

	function drag(element: HTMLElement) {
		return agendaDrag(element, {
			progress: () => progress,
			travel: () => travel,
			move: (to) => {
				if ((to === 0 || to === 1) && to !== progress) haptics.feather();
				progress = to;
			},
			dragging: (now) => (dragging = now),
			settle
		});
	}

	function keydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && progress > 0) {
			event.preventDefault();
			settle(0);
		}
	}
</script>

<svelte:window onkeydown={keydown} />

<button
	type="button"
	class={['scrim', { dragging }]}
	data-no-pull
	style:opacity={progress}
	inert={progress === 0}
	tabindex={-1}
	aria-label={m.calendar_agenda_collapse()}
	onclick={() => settle(0)}
	{@attach overPage}
></button>
<div class="presence" data-no-pull {@attach measure} {@attach overPage}>
	<div
		bind:this={sheet}
		class={['sheet', { dragging, expanded }]}
		style:block-size="{expandedHeight}px"
		style:--offset="{(1 - progress) * travel}px"
		{@attach drag}
	>
		<div class="header" data-sheet-header>
			<button
				type="button"
				class="handle"
				aria-label={expanded ? m.calendar_agenda_collapse() : m.calendar_agenda_expand()}
				aria-expanded={expanded}
				onclick={() => settle(expanded ? 0 : 1)}
			>
				<span aria-hidden="true"></span>
			</button>
		</div>
		<div class="content" {@attach measureHead}>
			{@render children(expanded)}
		</div>
	</div>
</div>

<style>
	.scrim {
		position: fixed;
		inset: 0;
		z-index: calc(var(--z-nav) - 2);
		background: var(--scrim);
		cursor: default;
		transition: opacity var(--dur-sheet) var(--spring-standard);
	}

	.presence {
		position: fixed;
		inset-inline: 0;
		inset-block-end: var(--chrome-bottom);
		/* The top bar and a gap, which the open sheet stays clear of (`measure`). */
		scroll-margin-block-start: calc(var(--shell-inset-top) + 8px);
		z-index: calc(var(--z-nav) - 1);
		pointer-events: none;
	}

	.sheet {
		display: flex;
		flex-direction: column;
		padding-inline: var(--safe-left) var(--safe-right);
		border-radius: var(--r-xl) var(--r-xl) 0 0;
		background: var(--surface-raised);
		box-shadow: var(--elev-3), var(--inner-light);
		transform: translateY(var(--offset));
		transition: transform var(--dur-sheet) var(--spring-standard);
		touch-action: none;
		pointer-events: auto;
		will-change: transform;
	}

	.dragging {
		transition: none;
	}

	.header {
		display: grid;
		place-items: center;
		block-size: 24px;
		flex: none;
		cursor: grab;
	}

	.dragging .header {
		cursor: grabbing;
	}

	.handle {
		display: grid;
		place-items: center;
		inline-size: 64px;
		block-size: 24px;
		cursor: inherit;
	}

	.handle span {
		inline-size: 40px;
		block-size: 4px;
		border-radius: var(--r-pill);
		background: var(--g8);
	}

	.handle:focus-visible {
		outline: 2px solid var(--focus);
		border-radius: var(--r-pill);
	}

	.content {
		flex: 1;
		min-block-size: 0;
		overflow: hidden;
		padding: 4px 20px calc(var(--shell-inset-bottom) + 18px);
	}

	.expanded .content {
		overflow-y: auto;
		overscroll-behavior: contain;
		touch-action: pan-y;
	}

	/*
	 * In a window too low for the shell's bars (AppShell) a sheet over the month would leave no room to
	 * scroll it from: the day's agenda follows the month in the page (important: over the heights above,
	 * set on the element).
	 */
	:global(html[data-bars-unpinned]) .presence {
		position: relative;
		inset: auto;
	}

	:global(html[data-bars-unpinned]) .sheet {
		block-size: auto !important;
		padding-inline: 0;
		border-radius: 0;
		box-shadow: none;
		transform: none;
		touch-action: auto;
	}

	:global(html[data-bars-unpinned]) .header,
	:global(html[data-bars-unpinned]) .scrim {
		display: none;
	}
</style>
