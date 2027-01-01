<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import IconGo from '~icons/material-symbols/arrow-forward';
	import Self from './Tile.svelte';

	interface Props {
		title: string;
		/** A word or two on the right of the title. */
		note?: string;
		/** Where all of it is. */
		page: 'services' | 'crashes' | 'installs' | 'actions' | 'announcements';
		/** The part of that page. */
		part?: string;
		children: Snippet;
	}

	/** What matters most of something; a click anywhere opens the rest. */
	let { title, note, page, part, children }: Props = $props();
</script>

<section>
	<header>
		<h2>
			<a href="{resolve(`/(site)/app/${page}`)}{part ? `#${part}` : ''}">
				{title}
				<IconGo aria-hidden="true" />
			</a>
		</h2>
		{#if note}<span class="figures">{note}</span>{/if}
	</header>
	{@render children()}
</section>

{#snippet preview()}
	<div style="inline-size: 360px">
		<Self title="Crashes" note="last 7 days" page="crashes"><p>Nothing crashed.</p></Self>
	</div>
{/snippet}

<style>
	section {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-inline-size: 0;
		padding: 18px 20px 20px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
		transition: background-color 150ms;
	}

	header {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
	}

	header > span {
		color: var(--text-muted);
		font: var(--type-ui);
		text-align: end;
	}

	h2 {
		font: var(--type-title-s);
	}

	a {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		color: var(--text);
		text-decoration: none;
	}

	/* The whole tile is the link. */
	a::after {
		content: '';
		position: absolute;
		inset: 0;
		z-index: 1;
		border-radius: inherit;
	}

	a:focus-visible {
		outline: none;
	}

	section:has(a:focus-visible) {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	a > :global(svg) {
		inline-size: 18px;
		block-size: 18px;
		color: var(--text-muted);
		transition: translate 180ms cubic-bezier(0.2, 0.7, 0.2, 1);
	}

	@media (hover: hover) {
		section:hover {
			background: color-mix(in srgb, var(--surface), var(--surface-hover) 45%);
		}

		section:hover a > :global(svg) {
			translate: 3px 0;
		}
	}

	section:active {
		background: color-mix(in srgb, var(--surface), var(--surface-hover) 70%);
	}

	@media (prefers-reduced-motion: reduce) {
		a > :global(svg) {
			transition: none;
		}
	}
</style>
