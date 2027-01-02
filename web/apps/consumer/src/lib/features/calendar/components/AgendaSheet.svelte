<script lang="ts">
	import type { Snippet } from 'svelte';
	import { on } from 'svelte/events';
	import { m } from '#lib/paraglide/messages.js';
	import { haptics } from '#lib/ui/haptics.svelte.ts';
	import type { IconPlace, TextPlace } from '#lib/ui/labelRoom.ts';
	import { askWindow } from '#lib/ui/leastWindow.ts';
	import { overPage } from '#lib/ui/overPage.ts';
	import { barsUnpinned, onBarsUnpinned, onTabBar } from '#lib/ui/shellBars.ts';
	import { agendaDrag } from './agendaDrag.ts';
	import {
		agendaWindow,
		foldedHeight,
		LEAST_TRAVEL,
		openHeight,
		wholeLines,
		type Line
	} from './agendaHeight.ts';

	interface Props {
		/** The room left under the month grid, in px: the collapsed sheet takes it, or more if it must. */
		room: number;
		/** The collapsed sheet's height, in px. */
		collapsed?: number;
		/** Where the collapsed sheet starts in the window, in px. */
		foldedTop?: number;
		/** 0 collapsed … 1 expanded; the page fades the Today button with it. */
		progress?: number;
		/** Where the agenda's heading stands in the window while the sheet is collapsed. */
		heading?: TextPlace;
		/** Where the floating button's icon stands, which the day's date keeps clear of. */
		button?: IconPlace;
		children: Snippet<[expanded: boolean]>;
	}

	let {
		room,
		collapsed = $bindable(0),
		foldedTop = $bindable(0),
		progress = $bindable(0),
		heading = $bindable(),
		button,
		children
	}: Props = $props();

	let viewport = $state(800);
	/** The room the open sheet leaves above it for the top bar, and what is under it, in px. */
	let above = $state(0);
	let under = $state(0);
	/** What of its foot the tab bar covers. */
	let covered = $state(0);
	let dragging = $state(false);
	let sheet = $state<HTMLElement>();
	/** The day's date with the word over it, from its top, and the lines after it. */
	let head = $state.raw<{ top: number; date: Line; lines: Line[] }>();

	const expandedHeight = $derived(openHeight(viewport, above, under));
	const beside = $derived(button && { start: button.start, up: viewport - under - button.top });
	const low = $derived(
		Math.min(foldedHeight(room, covered, head?.date, beside), expandedHeight - LEAST_TRAVEL)
	);
	const travel = $derived(Math.max(1, expandedHeight - low));
	const expanded = $derived(progress === 1);
	const open = $derived(progress > 0 || dragging);
	/** From its opening until it has slid down again. */
	let slides = $state(false);
	$effect(() => {
		if (open) slides = true;
	});

	function settle(target: 0 | 1) {
		if (target !== progress && (target === 0 || target === 1)) haptics.feather();
		progress = target;
	}

	function measure(presence: HTMLElement) {
		const update = () => {
			viewport = window.innerHeight;
			// In px, as the browser resolves the styles below: a safe area has no other way to be read.
			const { scrollMarginTop, scrollMarginBottom, bottom } = getComputedStyle(presence);
			above = parseFloat(scrollMarginTop) || 0;
			under = parseFloat(bottom) || 0;
			covered = Math.max(0, (parseFloat(scrollMarginBottom) || 0) - under);
		};
		/* In a window too low for the shell's bars it stands in the page, collapsed: nothing opens it. */
		const inPage = () => {
			update();
			if (!barsUnpinned()) return;
			dragging = false;
			progress = 0;
		};
		inPage();
		const offs = [on(window, 'resize', update), onBarsUnpinned(inPage), onTabBar(update)];
		return () => offs.forEach((off) => off());
	}

	/** What of it the collapsed sheet shows, line by line, and whether that is all. */
	const seen = $derived.by(() => {
		if (!head) return undefined;
		const whole = wholeLines(low, covered, head.lines, beside);
		return { lines: [head.date, ...head.lines.slice(0, whole)], all: whole === head.lines.length };
	});
	/** Collapsed, what a line cut by the tab bar or the button takes from the list's foot, in px. */
	const hiddenFoot = $derived(
		!seen || seen.all || open ? 0 : expandedHeight - seen.lines.at(-1)!.bottom
	);

	function measureHead(content: HTMLElement) {
		const element = content.querySelector('[data-sheet-heading]');
		const title = element?.querySelector('h2');
		if (!element || !title) return;
		const text = document.createRange();
		const endOf = (line: Element) => {
			text.selectNodeContents(line);
			return text.getBoundingClientRect().right;
		};
		let last = '';
		const read = () => {
			const top = (content.parentElement?.getBoundingClientRect().top ?? 0) - content.scrollTop;
			const bottomOf = (line: Element) => line.getBoundingClientRect().bottom - top;
			const now = {
				top: element.getBoundingClientRect().top - top,
				date: {
					end: Math.max(endOf(element.firstElementChild ?? title), endOf(title)),
					bottom: bottomOf(title)
				},
				lines: [...content.querySelectorAll('[data-sheet-line]')].map((line) => ({
					end: endOf(line),
					bottom: bottomOf(line)
				}))
			};
			if (JSON.stringify(now) === last) return;
			last = JSON.stringify(now);
			head = now;
		};
		read();
		// A new day is read as it is written: from a size observer, whatever follows the sheet's height
		// would change size while sizes are being told, which browsers report as an error of the page.
		const written = new MutationObserver(read);
		written.observe(content, { childList: true, characterData: true, subtree: true });
		let frame = 0;
		const observer = new ResizeObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(read);
		});
		observer.observe(element);
		observer.observe(content);
		// The list under it, whose lines come and go with the day's events.
		if (content.firstElementChild) observer.observe(content.firstElementChild);
		return () => {
			cancelAnimationFrame(frame);
			written.disconnect();
			observer.disconnect();
		};
	}

	$effect(() => {
		const top = viewport - under - low;
		heading = head &&
			seen && {
				end: Math.max(...seen.lines.map((line) => line.end)),
				top: top + head.top,
				bottom: top + seen.lines.at(-1)!.bottom
			};
	});

	/* Measured over the page only: in it the sheet is another, and the bars cover nothing. */
	$effect(() => {
		const asked = head && agendaWindow(above, under, covered, head.date, beside);
		if (asked && !barsUnpinned()) askWindow(asked);
	});
	$effect(() => () => askWindow(0));

	$effect(() => {
		collapsed = low;
		foldedTop = viewport - under - low;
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
		class={['sheet', { dragging, expanded, open, slides }]}
		style:block-size="{expandedHeight}px"
		style:--offset="{(1 - progress) * travel}px"
		ontransitionend={(event) => {
			if (event.target === event.currentTarget && !open) slides = false;
		}}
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
		<div class="content" style:--hidden-foot="{hiddenFoot}px" {@attach measureHead}>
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
		/* What the tab bar takes of the window, read there as well. */
		scroll-margin-block-end: var(--shell-inset-bottom);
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
		touch-action: var(--touch-grip);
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
		clip-path: inset(0 0 var(--hidden-foot));
	}

	/* As far from the edge as the floating button: room for a long date beside it. */
	:global(html[data-large-text]) .content {
		padding-inline: var(--gutter);
	}

	/* Folding, it keeps its lines until it has slid down. */
	.slides:not(.open) .content {
		transition: clip-path 0s linear var(--dur-sheet);
	}

	/* A row with the keyboard's focus is scrolled into sight there. */
	.content:focus-within {
		clip-path: none;
	}

	.expanded .content {
		overflow-y: auto;
		overscroll-behavior: contain;
		touch-action: var(--touch-swipe);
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

	:global(html[data-bars-unpinned]) .content {
		clip-path: none;
	}

	:global(html[data-bars-unpinned]) .header,
	:global(html[data-bars-unpinned]) .scrim {
		display: none;
	}
</style>
