<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		children: Snippet;
		label: string;
		/** The detail beside the directory on wide screens. */
		detail?: boolean;
	}

	let { children, label, detail = false }: Props = $props();
</script>

<section class={['panel', { detail }]} aria-label={label}>
	{@render children()}
</section>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		inline-size: var(--panel-w);
		max-block-size: 100%;
		min-block-size: 0;
		padding-block-start: var(--sp-2);
		border-radius: var(--r-xl);
		background: var(--bg);
		box-shadow:
			0 0 0 1px light-dark(transparent, var(--hairline-strong)),
			var(--elev-3),
			var(--inner-light);
		overflow: hidden;
		pointer-events: auto;
	}

	.detail {
		inline-size: var(--detail-w);
	}

	/*
	 * On a phone on its side larger text can fill the panel with the level's head alone, and leave
	 * its list no room: the level scrolls as a whole then, the head with it, as in a phone's low sheet.
	 * So it does in a low window where the note in place of the map stands above the panel (MapView.svelte
	 * `note-above`). The level and not the panel, which stays while the levels in it change: each keeps
	 * its own place, and a new one starts at its top.
	 */
	@media (height < 600px) {
		:global(:is(html[data-large-text], .note-above)) .panel > :global(.level) {
			flex: 0 1 auto;
			block-size: auto;
			overflow-y: auto;
			overscroll-behavior: contain;
			/* The bar with the title comes over the panel once its own title has scrolled away. */
			scroll-padding-block-start: calc(var(--topbar-h) + var(--safe-top));
			scrollbar-width: thin;
		}

		:global(:is(html[data-large-text], .note-above)) .panel :global([data-level-body]) {
			flex: none;
			overflow: visible;
		}
	}
</style>
