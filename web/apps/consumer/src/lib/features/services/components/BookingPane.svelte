<script lang="ts">
	import type { Snippet } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import type { ResolvedPathname } from '$app/types';
	import IconCaretDown from '~icons/ph/caret-down';
	import IconCaretUp from '~icons/ph/caret-up';
	import { m } from '#lib/paraglide/messages.js';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import { isTypingTarget } from '#lib/ui/platform.ts';
	import { registerShortcuts } from '#lib/ui/shortcuts.svelte.ts';
	import { overList } from '../overList.svelte.ts';

	interface Props {
		open: boolean;
		title: string;
		titleLang?: string;
		subtitle?: string;
		/** The open booking's link, as the list's cards link it. */
		current: ResolvedPathname;
		/** The bookings' links in list order: J and K, and the arrows, step through them. */
		items: readonly ResolvedPathname[];
		/** The list, where closing leads. */
		closeHref: ResolvedPathname;
		children: Snippet;
	}

	let { open, title, titleLang, subtitle, current, items, closeHref, children }: Props = $props();

	const index = $derived(items.indexOf(current));
	const previous = $derived(index > 0 ? items[index - 1] : undefined);
	const next = $derived(items[index + 1]);

	const list = overList(
		() => closeHref,
		() => open
	);
	let wasOpen = false;
	afterNavigate(() => {
		/* Reached by a link or stepped to, it gives the focus to its own card, not to the one pressed. */
		if (wasOpen && !open) {
			document
				.querySelector<HTMLElement>(`main a[href="${CSS.escape(current)}"]`)
				?.focus({ preventScroll: true });
		}
		wasOpen = open;
	});

	/* What the print rules below go by: the pane is a shared part, and has no mark of its own. */
	$effect(() => {
		if (!open) return;
		document.documentElement.toggleAttribute('data-booking-open', true);
		return () => document.documentElement.removeAttribute('data-booking-open');
	});

	function step(href: ResolvedPathname | undefined) {
		if (href) list.step(href);
	}

	registerShortcuts(
		() =>
			open && [
				...(items.length > 1 ? [{ keys: [['j'], ['k']], label: m.ui_keys_step() }] : []),
				{ keys: [['esc']], label: m.ui_keys_close() }
			]
	);

	function keydown(event: KeyboardEvent) {
		if (!open || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
		if (isTypingTarget(event.target)) return;
		/* A question over the pane, or the ticket's code on the whole screen, keeps its keys. */
		if (document.querySelectorAll('dialog[open]').length > 1) return;
		if (event.key !== 'j' && event.key !== 'k') return;
		event.preventDefault();
		step(event.key === 'j' ? next : previous);
	}
</script>

<svelte:window onkeydown={keydown} />

<Overlay
	{open}
	{title}
	{titleLang}
	{subtitle}
	wide="side"
	onlyWhileShown
	ownEntry
	onclose={list.close}
>
	{#snippet actions()}
		{#if items.length > 1 && index >= 0}
			<IconButton
				icon={IconCaretUp}
				label={m.ui_previous()}
				disabled={!previous}
				shortcut={['k']}
				onclick={() => step(previous)}
			/>
			<IconButton
				icon={IconCaretDown}
				label={m.ui_next()}
				disabled={!next}
				shortcut={['j']}
				onclick={() => step(next)}
			/>
		{/if}
	{/snippet}
	<!-- As wide as a phone's page, and laid out like one. -->
	<div class="booking">{@render children()}</div>
</Overlay>

<style>
	.booking {
		--page-gap: var(--sp-5);
		container: page / inline-size;
	}

	/* On paper the booking is the page, under the page's own name: the list stays on the screen. */
	@media print {
		:global(html[data-booking-open] main .page > :not(header)),
		:global(html[data-booking-open] main .page > header p),
		:global(html[data-booking-open] main .page > header .actions),
		:global(html[data-booking-open] main .page > header .back),
		:global(html[data-booking-open] dialog.wide-side[open] > header .actions) {
			display: none;
		}

		:global(html[data-booking-open] dialog.wide-side[open]) {
			position: absolute;
			inset: 5rem 0 auto;
			inline-size: auto;
			max-inline-size: none;
			overflow: visible;
			box-shadow: none;
		}

		:global(html[data-booking-open] dialog.wide-side[open]::backdrop) {
			display: none;
		}

		:global(html[data-booking-open] dialog.wide-side[open] > .body) {
			overflow: visible;
			contain: none;
		}
	}
</style>
