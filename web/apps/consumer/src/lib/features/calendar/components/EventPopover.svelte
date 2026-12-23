<script lang="ts">
	import { isPopoverOpen } from '#lib/ui/popoverOpen.ts';
	import { tabOut } from '#lib/ui/tabOut.ts';
	import type { MoodleEnrolledCourse } from '@mybicocca/data-api/elearning';
	import { on } from 'svelte/events';
	import { m } from '#lib/paraglide/messages.js';
	import { displayTitle } from '../format.ts';
	import type { CalendarEvent } from '../model.ts';
	import DetailPanel from './DetailPanel.svelte';

	interface Props {
		/** The open event's id: the card carrying it is the anchor. Null when closed. */
		eventId: string | null;
		event: CalendarEvent | undefined;
		courses: readonly MoodleEnrolledCourse[] | undefined;
		/** Closes the details; `refocus` returns focus to the event's card. */
		onclose: (refocus: boolean) => void;
	}

	let { eventId, event, courses, onclose }: Props = $props();

	/* Chrome 125 to 128 anchor but call the placement inset-area: placed by hand there (see Popover). */
	const anchored =
		typeof CSS !== 'undefined' &&
		CSS.supports('anchor-name', '--a') &&
		CSS.supports('position-area', 'block-end');

	/*
	 * Chrome 133 to 138 place an anchored popover from where the card would be with the week
	 * strip not scrolled: a card of the week on screen gets its details a week's width to the
	 * right, out of the window (CI and locally, 136: the card at x 490, the details at 1570). Seen
	 * once, they are placed by hand from then on.
	 */
	let misplaced = $state(false);
	const manual = $derived(!anchored || misplaced);

	let surface = $state<HTMLElement>();
	let x = $state<number>();
	let y = $state<number>();

	const card = (id: string) =>
		document.querySelector<HTMLElement>(`[data-event="${CSS.escape(id)}"]`);

	/* Without CSS anchor positioning: beside the card, inside the window. */
	function place(id: string) {
		const rect = card(id)?.getBoundingClientRect();
		if (!rect || !surface) return;
		const width = surface.offsetWidth;
		const right = rect.right + 8 + width <= window.innerWidth;
		x = right ? rect.right + 8 : Math.max(8, rect.left - 8 - width);
		y = Math.min(Math.max(8, rect.top), window.innerHeight - surface.offsetHeight - 8);
	}

	/** Whether anchored details left the window while their card is in it (`misplaced`). */
	function outOfWindow(box: HTMLElement, source: HTMLElement) {
		const card = source.getBoundingClientRect();
		const details = box.getBoundingClientRect();
		const cardShown = card.right > 0 && card.left < window.innerWidth;
		return cardShown && (details.left >= window.innerWidth || details.right <= 0);
	}

	/* Never without its anchor: with no card on screen it would float to the window's corner. */
	$effect(() => {
		if (!surface) return;
		const shown = isPopoverOpen(surface);
		const id = event ? eventId : null;
		const source = id ? card(id) : null;
		if (id && source) {
			if (!shown) {
				surface.showPopover({ source });
				surface.focus({ preventScroll: true });
			}
			if (manual) place(id);
			else {
				const open = surface;
				requestAnimationFrame(() => {
					if (isPopoverOpen(open) && outOfWindow(open, source)) misplaced = true;
				});
			}
		} else if (shown) {
			surface.hidePopover();
		}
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
</script>

<svelte:document onkeydown={keydown} />

<div
	bind:this={surface}
	class={['popover', { manual }]}
	popover="manual"
	role="dialog"
	aria-label={event ? displayTitle(event) : m.calendar_detail_title_fallback()}
	tabindex="-1"
	onkeydown={tabbing}
	style:--x={x === undefined ? undefined : `${x}px`}
	style:--y={y === undefined ? undefined : `${y}px`}
	{@attach dismiss}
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

	.manual {
		margin: 0;
		inset: var(--y) auto auto var(--x);
		position-area: none;
		position-try-fallbacks: none;
	}
</style>
