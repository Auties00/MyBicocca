<script lang="ts">
	import { onDestroy, onMount, type Snippet } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { DRAG_CLICK_MS } from '#lib/ui/dragClick.ts';
	import { filterStrip } from '#lib/ui/stickyStrip.ts';
	import { sheetPlaces, type Detent } from '../sheetHeights.ts';
	import { setSheetHead } from './sheetHead.ts';

	interface Props {
		children: Snippet;
		label: string;
		detent: Detent;
		/** The level's head scrolls with its list. */
		whole: boolean;
		heights: Record<Detent, number>;
		/** How much of the sheet shows: the detent's height, or where a drag holds it. */
		visible: number;
		/** The height a drag holds the sheet at; undefined when it lets go. */
		ondrag: (height: number | undefined) => void;
		ondetent: (detent: Detent) => void;
		/** The height of the shown level's head, which the lowered sheet keeps in view. */
		onhead: (height: number) => void;
	}

	let { children, label, detent, whole, heights, visible, ondrag, ondetent, onhead }: Props =
		$props();

	setSheetHead((node) => {
		onhead(node.offsetHeight);
		const observer = new ResizeObserver(() => onhead(node.offsetHeight));
		observer.observe(node);
		return () => observer.disconnect();
	});

	const places = $derived(sheetPlaces(heights));

	let dragging = $state(false);
	let measured = $state(false);
	let start = 0;
	let origin = 0;
	let lastY = 0;
	let lastT = 0;
	let velocity = 0;
	let pointer: number | undefined;
	let moved = false;
	/* When the drag ended. */
	let ended = 0;

	onMount(() => {
		// The first layout measures both the viewport and the peek header.
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => (measured = true));
		});
		return () => cancelAnimationFrame(frame);
	});

	/** With one place only, nothing raises or lowers the sheet. */
	const still = $derived(places.length === 1);

	/** Where a drag may start: anywhere while lowered, only the grip and header when raised. */
	function grabs(event: PointerEvent): boolean {
		if (event.button !== 0 || !(event.target instanceof Element)) return false;
		if (event.target.closest('input, textarea, select')) return false;
		if (still) return false;
		const from = whole ? '[data-grip]' : '[data-grip], [data-level-head]';
		return detent !== 'full' || !!event.target.closest(from);
	}

	/* The drag is followed on the window, so it goes on when the finger leaves the sheet. */
	function pointerdown(event: PointerEvent) {
		/* A tap on the list of the sheet just raised is no part of the drag before it. */
		if (pointer === undefined) moved = false;
		if (!grabs(event)) return;
		pointer = event.pointerId;
		start = lastY = event.clientY;
		lastT = event.timeStamp;
		origin = heights[detent];
		velocity = 0;
		moved = false;
		window.addEventListener('pointermove', pointermove);
		window.addEventListener('pointerup', pointerup);
		window.addEventListener('pointercancel', pointerup);
	}

	function release() {
		pointer = undefined;
		window.removeEventListener('pointermove', pointermove);
		window.removeEventListener('pointerup', pointerup);
		window.removeEventListener('pointercancel', pointerup);
	}

	onDestroy(release);

	function pointermove(event: PointerEvent) {
		if (event.pointerId !== pointer) return;
		const dy = event.clientY - start;
		if (!moved) {
			if (Math.abs(dy) < 6) return;
			moved = true;
			dragging = true;
		}
		const height = origin - dy;
		const max = heights.full;
		const min = heights.peek;
		/* Past the end detents the sheet resists, as if on a spring. */
		ondrag(
			height > max
				? max + Math.sqrt(height - max) * 2
				: height < min
					? min - Math.sqrt(min - height) * 2
					: height
		);
		const dt = event.timeStamp - lastT;
		if (dt > 0) velocity = (event.clientY - lastY) / dt;
		lastY = event.clientY;
		lastT = event.timeStamp;
	}

	function pointerup(event: PointerEvent) {
		if (event.pointerId !== pointer) return;
		release();
		ended = event.timeStamp;
		if (!moved || !dragging) return;
		const height = visible;
		dragging = false;
		ondrag(undefined);
		/* A flick moves one detent its way; a slow drag settles on the nearest. */
		const index = places.findIndex((place) => heights[place] === heights[detent]);
		let next: Detent;
		if (Math.abs(velocity) > 0.5) {
			next = places[Math.max(0, Math.min(places.length - 1, index + (velocity < 0 ? 1 : -1)))];
		} else {
			next = places.reduce((best, candidate) =>
				Math.abs(heights[candidate] - height) < Math.abs(heights[best] - height) ? candidate : best
			);
		}
		ondetent(next);
	}

	/* A drag must not also activate the row it started on. */
	function click(event: MouseEvent) {
		const own = moved && event.timeStamp - ended < DRAG_CLICK_MS;
		moved = false;
		if (!own) return;
		event.preventDefault();
		event.stopPropagation();
	}

	/*
	 * Typing a search, or reaching the list from the keyboard, raises the sheet to show it. A tap
	 * also focuses the row it lands on, but it keeps the sheet where it is: only keyboard focus
	 * (:focus-visible) counts.
	 */
	function focusin(event: FocusEvent) {
		const target = event.target;
		// Raised only for want of a lower place, it is to stay up once the window grows.
		if ((detent === 'full' && !still) || !(target instanceof Element)) return;
		if (target.closest('input')) ondetent('full');
		else if (
			target.matches(':focus-visible') &&
			!target.closest('[data-grip], [data-level-head]')
		) {
			ondetent('full');
		}
	}

	function wheel(event: WheelEvent) {
		if (detent !== 'full' && event.deltaY > 0) ondetent('full');
	}

	function toggle() {
		ondetent(detent === 'full' ? places.at(-2)! : detent === 'half' ? 'full' : 'half');
	}
</script>

<section
	class={['sheet', detent, { dragging, measured, whole, still }]}
	aria-label={label}
	style:--full={`${heights.full}px`}
	style:--shown={`${visible}px`}
	onpointerdown={pointerdown}
	onclickcapture={click}
	onfocusin={focusin}
	onwheel={wheel}
>
	<!-- Counted in the room the shell's bars leave (barRoom.ts): in a low window they let go for the list. -->
	<div class="grip" data-grip {@attach filterStrip}>
		{#if !still}
			<button
				type="button"
				class="handle"
				aria-label={detent === 'full' ? m.map_sheet_collapse() : m.map_sheet_expand()}
				aria-expanded={detent === 'full'}
				onclick={toggle}
			>
				<span class="bar"></span>
			</button>
		{/if}
	</div>
	<div class="content">
		{@render children()}
	</div>
</section>

<style>
	.sheet {
		position: absolute;
		inset-inline: 0;
		inset-block-end: 0;
		z-index: 2;
		display: flex;
		flex-direction: column;
		block-size: var(--full);
		border-radius: var(--r-xl) var(--r-xl) 0 0;
		background: var(--bg);
		box-shadow:
			0 0 0 1px light-dark(var(--hairline), var(--hairline-strong)),
			0 -8px 32px -12px color-mix(in oklch, var(--shadow-color) 28%, transparent),
			var(--inner-light);
		transform: translateY(calc(var(--full) - var(--shown)));
		touch-action: none;
		--level-end: calc(var(--shell-inset-bottom) + 24px);
	}

	/*
	 * The filters' row moves sideways only: with the chips' room for a finger it is some px higher than it shows, and a
	 * finger drawn up from it scrolled the row by those, not the sheet. Where the head scrolls with the list it is a
	 * part of that.
	 */
	.sheet:not(.whole):not(.still) :global([data-level-head] .chips) {
		touch-action: pan-x;
	}

	.measured:not(.dragging) {
		transition: transform var(--dur-sheet) var(--ease-sheet);
	}

	/* Lowered, only the header shows: the body would peek around the floating tab bar. */
	.peek:not(.dragging) {
		--level-body-opacity: 0;
	}

	.full .content {
		touch-action: pan-y;
	}

	/* Nothing to drag: a finger scrolls the list, or the page, from anywhere on it. */
	.still {
		touch-action: pan-y;
	}

	.grip {
		display: flex;
		justify-content: center;
		flex: none;
		block-size: 24px;
	}

	.handle {
		display: grid;
		place-items: center;
		inline-size: 64px;
		block-size: 24px;
		border-radius: var(--r-pill);
		cursor: grab;
		touch-action: none;
	}

	.handle:focus-visible {
		outline-offset: -4px;
	}

	.bar {
		inline-size: 36px;
		block-size: 4px;
		border-radius: 2px;
		background: var(--border-strong);
	}

	.content {
		flex: 1;
		min-block-size: 0;
	}

	/* A row brought into sight (the keyboard, a screen reader, a search in the page) comes clear of the tab bar. */
	.sheet :global([data-level-body]) {
		scroll-padding-block-end: calc(var(--shell-inset-bottom) + 8px);
	}

	/* As MapPanel does on wide screens: the level scrolls, its head with the list. */
	.whole :global([data-level]) {
		overflow-y: auto;
		overscroll-behavior: contain;
		scroll-padding-block-end: calc(var(--shell-inset-bottom) + 8px);
		scrollbar-width: thin;
	}

	.whole :global([data-level-body]) {
		flex: none;
		overflow: visible;
	}

	/* The page scrolls too, to the tab bar at its end: a finger at the list's end goes on to it. */
	:global(html[data-bars-unpinned]) .whole :global([data-level]) {
		overscroll-behavior: auto;
	}
</style>
