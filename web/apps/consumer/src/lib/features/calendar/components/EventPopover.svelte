<script lang="ts">
	import { anchors, anchorsBadly } from '#lib/ui/anchoring.ts';
	import { followMoves } from '#lib/ui/followMoves.ts';
	import { holdStill, letGo } from '#lib/ui/holdStill.ts';
	import { overPage } from '#lib/ui/overPage.ts';
	import { isPopoverOpen } from '#lib/ui/popoverOpen.ts';
	import { tabOut } from '#lib/ui/tabOut.ts';
	import { systemEdges, windowSize } from '#lib/ui/windowRoom.ts';
	import { onTabLeft } from '#lib/ui/tabLeft.ts';
	import type { MoodleEnrolledCourse } from '@mybicocca/data-api/elearning';
	import { on } from 'svelte/events';
	import { m } from '#lib/paraglide/messages.js';
	import { displayTitle } from '../format.ts';
	import type { CalendarEvent } from '../model.ts';
	import DetailPanel from './DetailPanel.svelte';
	import { followWhileOpen, notBeside, placeBeside } from './eventPlacement.ts';

	interface Props {
		/** The open event's id: the card carrying it is the anchor. Null when closed. */
		eventId: string | null;
		event: CalendarEvent | undefined;
		courses: readonly MoodleEnrolledCourse[] | undefined;
		/** Closes the details; `refocus` returns focus to the event's card. */
		onclose: (refocus: boolean) => void;
	}

	let { eventId, event, courses, onclose }: Props = $props();

	const anchored = anchors();
	const wouldAnchor = anchorsBadly();

	/* Without a top layer the page's container holds it (overPage.ts): in Firefox 115, 256 px beside. */
	const layered = typeof CSS !== 'undefined' && CSS.supports('selector(:popover-open)');

	/*
	 * Browsers that anchor do not all anchor well where the week strip scrolls under the cards:
	 * Chrome 133 to 138 put the details a week's width to the right, out of the window (136: the
	 * card at x 490, the details at 1570), and Firefox 162 some 520 px too far right, part of them
	 * out of it (4 of 10 events, one with 22 of its 380 px showing). Details that cross the window's
	 * edge or stand away from their card are placed by hand, from then on.
	 */
	let misplaced = $state(false);
	const manual = $derived(!anchored || misplaced);

	let surface = $state<HTMLElement>();
	let x = $state<number>();
	let y = $state<number>();

	const card = (id: string) =>
		document.querySelector<HTMLElement>(`[data-event="${CSS.escape(id)}"]`);

	/* By hand: beside the card, inside the window (eventPlacement.ts). */
	function place(id: string) {
		const rect = card(id)?.getBoundingClientRect();
		if (!rect || !surface) return;
		({ x, y } = placeBeside(
			rect,
			{ width: surface.offsetWidth, height: surface.offsetHeight },
			windowSize(),
			systemEdges()
		));
	}

	/* Never without its anchor: with no card on screen it would float to the window's corner. */
	$effect(() => {
		if (!surface) return;
		const shown = isPopoverOpen(surface);
		const id = event ? eventId : null;
		const source = id ? card(id) : null;
		if (id && source) {
			if (!shown) {
				letGo(surface);
				surface.showPopover({ source });
				surface.focus({ preventScroll: true });
			}
			if (manual) place(id);
			else {
				const open = surface;
				requestAnimationFrame(() => {
					if (isPopoverOpen(open) && notBeside(open, source)) misplaced = true;
				});
			}
		} else if (shown) {
			if (!manual) holdStill(surface);
			surface.hidePopover();
		}
	});

	/*
	 * Placed by hand, the details follow their card while they are open: as the page or the week
	 * strip scrolls, and as the window changes size. Anchored ones follow by themselves.
	 */
	$effect(() => {
		const id = event ? eventId : null;
		const open = surface;
		if (!id || !manual || !open) return;
		return followWhileOpen(() => {
			if (isPopoverOpen(open)) place(id);
		});
	});

	/* In Safari, which would anchor, also where nothing tells that the card moved: an iPad is turned. */
	$effect(() => {
		const id = event ? eventId : null;
		const open = surface;
		if (!id || !open || !wouldAnchor) return;
		return followMoves(
			() => card(id),
			() => {
				if (isPopoverOpen(open)) place(id);
			}
		);
	});

	/*
	 * And as they grow, once open: larger text can take them past the window's edge, and anchored ones
	 * into what the system keeps of it.
	 */
	$effect(() => {
		const id = event ? eventId : null;
		const open = surface;
		if (!id || !open) return;
		const grown = new ResizeObserver(() => {
			if (!isPopoverOpen(open)) return;
			const source = card(id);
			if (manual) place(id);
			else if (source && notBeside(open, source)) misplaced = true;
		});
		grown.observe(open);
		return () => grown.disconnect();
	});

	/*
	 * Light dismiss by hand: a click on another event swaps the details instead of closing them.
	 * Closed, it lets clicks be: the event may be open in a dialog instead.
	 */
	function dismiss(element: HTMLElement) {
		return on(
			document,
			'pointerdown',
			(pointer) => {
				if (!eventId || !isPopoverOpen(element)) return;
				if (!(pointer.target instanceof Node)) return;
				if (element.contains(pointer.target)) return;
				if (pointer.target instanceof Element && pointer.target.closest('[data-event]')) return;
				onclose(false);
			},
			{ capture: true }
		);
	}

	/* Escape closes the details wherever focus went, the body included. */
	function keydown(key: KeyboardEvent) {
		if (key.key !== 'Escape' || key.defaultPrevented || !eventId) return;
		if (!surface || !isPopoverOpen(surface)) return;
		key.preventDefault();
		onclose(true);
	}

	/**
	 * The details sit at the end of the document, so Tab carries on from the event's card: back to
	 * it before the first control, on to what follows it after the last. Either way they close: the
	 * focus never sits outside them while they are open.
	 */
	function tabbing(key: KeyboardEvent) {
		if (!surface || !eventId) return;
		const source = card(eventId);
		if (!source) return;
		const out = tabOut(key, surface, source);
		if (!out) return;
		key.preventDefault();
		(out.to ?? source).focus();
		onclose(false);
	}

	function closeBehindTab(element: HTMLElement) {
		return onTabLeft(element, () => {
			if (eventId) onclose(false);
		});
	}
</script>

<svelte:document onkeydown={keydown} />

<div
	bind:this={surface}
	class={['popover', { manual }]}
	popover="manual"
	data-event-details
	role="dialog"
	aria-label={event ? displayTitle(event) : m.calendar_detail_title_fallback()}
	tabindex="-1"
	onkeydown={tabbing}
	style:--x={x === undefined ? undefined : `${x}px`}
	style:--y={y === undefined ? undefined : `${y}px`}
	{@attach dismiss}
	{@attach closeBehindTab}
	{@attach layered ? undefined : overPage}
>
	{#if eventId && event}
		<DetailPanel {event} {courses} onclose={() => onclose(true)} dense />
	{/if}
</div>

<style>
	.popover {
		position: fixed;
		inset: auto;
		margin: 8px;
		inline-size: min(380px, calc(100vw - 32px));
		max-block-size: min(
			600px,
			calc(var(--vv-height, 100dvh) - 32px - var(--safe-top) - var(--safe-bottom))
		);
		overflow: hidden;
		flex-direction: column;
		padding: 0;
		border-radius: var(--r-lg);
		background: var(--surface-raised);
		color: var(--text);
		box-shadow: var(--elev-overlay), var(--inner-light);
		position-anchor: --calendar-event;
		position-area: inline-end span-block-end;
		position-try-fallbacks:
			flip-inline,
			block-end span-inline-end,
			block-start span-inline-end;
		opacity: 0;
		transform: scale(0.97);
		transition:
			opacity 120ms var(--ease-out),
			transform 120ms var(--ease-out),
			overlay 120ms allow-discrete,
			display 120ms allow-discrete;
		outline: none;
	}

	.popover:popover-open {
		display: flex;
		opacity: 1;
		transform: none;
		transition-duration: 200ms;
		transition-timing-function: var(--ease-out-expo);
	}

	@starting-style {
		.popover:popover-open {
			opacity: 0;
			transform: scale(0.97);
		}
	}

	/* Safari 26.0 and 26.1 would leave it at the start of its transition, invisible (see Popover). */
	@supports (position-area: block-end) and (not (position-visibility: always)) {
		.popover:not(.manual) {
			transition: none;
		}
	}

	.manual {
		margin: 0;
		inset: var(--y) auto auto var(--x);
		position-anchor: auto;
		position-area: none;
		position-try-fallbacks: none;
	}
</style>
