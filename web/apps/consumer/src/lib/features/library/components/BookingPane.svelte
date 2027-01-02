<!--
	A booking over the two lists it is opened from, from 600 px up. The arrows, J and K go through the
	bookings in the lists' order; closing goes back to the lists.
-->
<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import IconCaretDown from '~icons/ph/caret-down';
	import IconCaretUp from '~icons/ph/caret-up';
	import { m } from '#lib/paraglide/messages.js';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { lastOpen } from '#lib/ui/lastOpen.svelte.ts';
	import { focusBack } from '#lib/ui/opener.ts';
	import Overlay from '#lib/ui/Overlay.svelte';
	import { hasMod, isTypingTarget } from '#lib/ui/platform.ts';
	import { registerShortcuts } from '#lib/ui/shortcuts.svelte.ts';
	import { bookingsHref, reservationHref } from '../links.ts';
	import ReservationPage from './ReservationPage.svelte';

	interface Props {
		/** The open booking, from the address. */
		id: number | undefined;
		/** Every booking, as the lists show them. */
		ids: readonly number[];
	}

	let { id, ids }: Props = $props();

	/* Closing leaves the address at once: the booking stays until the pane has slid out. */
	const shown = lastOpen(
		() => id !== undefined,
		() => id
	);
	/* A link to a booking finds it open. */
	// svelte-ignore state_referenced_locally
	let atOnce = $state(id !== undefined);
	$effect(() => {
		if (id === undefined) atOnce = false;
	});

	const index = $derived(id === undefined ? -1 : ids.indexOf(id));
	/* From one the lists no longer show, the last and the first. */
	const previous = $derived(index < 0 ? ids.at(-1) : ids[index - 1]);
	const next = $derived(index < 0 ? ids[0] : ids[index + 1]);
	const steppable = $derived(id !== undefined && ids.length > (index < 0 ? 0 : 1));

	/* Whether the entry before this one in the history is the lists, for closing to go back to it. */
	let fromLists = false;
	let stepping = false;
	let before: number | undefined;
	afterNavigate(({ type, from }) => {
		if (!stepping)
			fromLists = type !== 'popstate' && id !== undefined && from?.url.pathname === bookingsHref();
		stepping = false;
		/* Closed, it gives the focus to its own card: Safari has none on a pressed link to give it back to. */
		if (before !== undefined && id === undefined) {
			const card = document.querySelector<HTMLElement>(
				`main .bookings a[href="${CSS.escape(reservationHref(before))}"]`
			);
			if (card) focusBack(card);
		}
		before = id;
	});

	function step(to: number | undefined) {
		if (to === undefined) return;
		stepping = true;
		void goto(reservationHref(to), { replace: true, reset: false });
	}

	function close() {
		if (fromLists) history.back();
		else void goto(bookingsHref(), { replace: true, reset: false });
	}

	registerShortcuts(() => [
		...(steppable ? [{ keys: [['j'], ['k']], label: m.ui_keys_step() }] : []),
		...(id !== undefined ? [{ keys: [['esc']], label: m.ui_keys_close() }] : [])
	]);

	function keydown(event: KeyboardEvent) {
		if (event.defaultPrevented || event.altKey || event.shiftKey || hasMod(event)) return;
		if (event.ctrlKey || event.metaKey || !steppable || isTypingTarget(event.target)) return;
		/* Over the pane, a question or the check-in has the keys. */
		if (document.querySelectorAll('dialog[open]').length > 1) return;
		const key = event.key.toLowerCase();
		if (key !== 'j' && key !== 'k') return;
		event.preventDefault();
		step(key === 'j' ? next : previous);
	}
</script>

<svelte:window onkeydown={keydown} />

<Overlay
	open={id !== undefined}
	title={m.library_reservation_details()}
	wide="side"
	onlyWhileShown
	ownEntry
	instantEntrance={atOnce}
	onclose={close}
>
	{#snippet actions()}
		{#if steppable}
			<IconButton
				icon={IconCaretUp}
				label={m.ui_previous()}
				shortcut={['K']}
				disabled={previous === undefined}
				onclick={() => step(previous)}
			/>
			<IconButton
				icon={IconCaretDown}
				label={m.ui_next()}
				shortcut={['J']}
				disabled={next === undefined}
				onclick={() => step(next)}
			/>
		{/if}
	{/snippet}
	{#key shown.current}
		{#if shown.current !== undefined}
			<!-- The part of the page that changes: it alone fades in. -->
			<div data-vt-page>
				<ReservationPage id={shown.current} docked onclose={close} />
			</div>
		{/if}
	{/key}
</Overlay>
