<script lang="ts">
	import { onMount } from 'svelte';
	import { on } from 'svelte/events';
	import { m } from '#lib/paraglide/messages.js';
	import { coverPage } from './coverPage.ts';
	import { keepScrollPlaces } from './scrollPlaces.ts';
	import { videoFillsScreen } from './phoneTurned.ts';
	import { followPhone, phoneTurned } from './turnedPhone.svelte.ts';

	/*
	 * Over the whole page while a phone lies on its side (see phoneTurned.ts), except under a video in
	 * full screen. The events of iOS's own don't bubble, but pass through the document on their way down.
	 */
	let message = $state<HTMLElement>();
	let watching = $state(false);
	const shown = $derived(phoneTurned.covering && !watching);

	const look = () => (watching = videoFillsScreen());

	onMount(() => {
		const stop = followPhone();
		const ended = () => setTimeout(look);
		const videos = ['webkitbeginfullscreen', 'webkitendfullscreen'];
		look();
		const offFullscreen = on(document, 'fullscreenchange', look);
		for (const type of videos) document.addEventListener(type, ended, true);
		return () => {
			stop();
			offFullscreen();
			for (const type of videos) document.removeEventListener(type, ended, true);
		};
	});

	onMount(() => {
		const places = keepScrollPlaces(() => phoneTurned.holding);
		const stop = $effect.root(() => {
			let was = false;
			$effect(() => {
				const now = phoneTurned.holding;
				if (now && !was) places.hold();
				if (was && !now) places.restore();
				was = now;
			});
		});
		return () => {
			stop();
			places.stop();
		};
	});

	$effect(() => {
		if (shown && message)
			return coverPage(message, `${m.ui_turn_phone_title()}. ${m.ui_turn_phone_text()}`);
	});
</script>

{#if shown}
	<div
		bind:this={message}
		class="message"
		data-turn-message
		role="alertdialog"
		aria-modal="true"
		aria-labelledby="turn-phone-title"
		aria-describedby="turn-phone-text"
		tabindex="-1"
	>
		<div class="content">
			<span class="phone" aria-hidden="true"></span>
			<div class="words">
				<p id="turn-phone-title" class="title">{m.ui_turn_phone_title()}</p>
				<p id="turn-phone-text" class="text">{m.ui_turn_phone_text()}</p>
			</div>
		</div>
	</div>
{/if}

<style>
	/* Everything else, dialogs and menus of the top layer too: see coverPage.ts. */
	:global(html[data-phone-turned] body *:not([data-turn-message], [data-turn-message] *)) {
		visibility: hidden !important;
	}

	:global(html[data-phone-turned] body [data-turn-message]),
	:global(html[data-phone-turned] body [data-turn-message] *) {
		visibility: visible !important;
	}

	:global(html[data-phone-turned] ::backdrop) {
		display: none !important;
	}

	/* Laid out as upright: see turnedPhone.svelte.ts. The message and a video in full screen go by the window. */
	:global(html[data-upright-width] body) {
		inline-size: var(--upright-width);
	}

	/*
	 * Safari 27 leaves the page as far up as the keyboard had moved it (`--vv-top`) once the keyboard has
	 * gone with the turn, and what is fixed with it: the message reaches as much further down, and its
	 * words stand in the middle of what is seen.
	 */
	.message {
		position: fixed;
		inset: 0 0 calc(-1 * var(--vv-top));
		z-index: 2147483000;
		display: flex;
		overflow: auto;
		padding: calc(12px + var(--safe-top) + var(--vv-top)) calc(24px + var(--safe-right))
			calc(12px + var(--safe-bottom)) calc(24px + var(--safe-left));
		background: var(--bg);
		color: var(--text);
		overscroll-behavior: contain;
		outline: none;
	}

	/* Centred by its margins: a taller message then scrolls from its top. */
	.content {
		display: flex;
		align-items: center;
		gap: clamp(16px, 5vw, 40px);
		margin: auto;
	}

	.words {
		display: grid;
		gap: 4px;
		min-inline-size: 0;
	}

	/* Never taller than the window has room for: it can't be reached by scrolling under a dialog. */
	.title {
		font: var(--type-title-l);
		font-size: min(1.75rem, 15vh, 9vw);
		letter-spacing: var(--track-title-l);
	}

	.text {
		color: var(--text-muted);
		font: var(--type-body);
		font-size: min(1rem, 9vh, 6vw);
	}

	/* The phone, turning upright. */
	.phone {
		flex: none;
		position: relative;
		inline-size: 54px;
		block-size: 96px;
		margin-inline: 21px;
		border: 3px solid currentColor;
		border-radius: 12px;
		color: var(--accent-text);
	}

	.phone::after {
		content: '';
		position: absolute;
		inset-block-end: 6px;
		inset-inline: 14px;
		block-size: 3px;
		border-radius: 2px;
		background: currentColor;
	}

	@media (forced-colors: active) {
		.phone::after {
			background: CanvasText;
		}
	}

	/* Too narrow or too low for both: the words. */
	@media (width < 400px), (height < 140px) {
		.phone {
			display: none;
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		.phone {
			animation: upright 2.4s var(--ease-in-out) 3;
		}

		@keyframes upright {
			0%,
			25% {
				transform: rotate(-90deg);
			}

			60%,
			100% {
				transform: none;
			}
		}
	}
</style>
