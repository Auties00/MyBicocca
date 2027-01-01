<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import IconClose from '~icons/ph/x';
	import Laptop from './Laptop.svelte';
	import { sized } from './picture.ts';
	import { SAMPLES } from './samples.ts';
	import Self from './WebDialog.svelte';

	interface Props {
		title: string;
		/** Written by the shared format, so it is safe to show. */
		html: string;
	}

	/** How the web app shows an announcement on a computer, in its own colours: its Dialog and Prose. */
	let { title, html }: Props = $props();
</script>

<div class="scrim" data-theme="dark" data-palette="bicocca">
	<div class="dialog">
		<div class="head">
			<h3 class={{ empty: !title }}>{title || 'Title'}</h3>
			<span class="close"><IconClose aria-hidden="true" /></span>
		</div>
		<!-- It scrolls, so the keyboard has to reach it. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class={['text', { empty: !html }]} role="group" aria-label="Text" tabindex="0">
			<!-- eslint-disable-next-line svelte/no-at-html-tags -- written by html.ts -->
			{@html sized(html) || '<p>Text</p>'}
		</div>
		<span class="ok">OK</span>
	</div>
</div>

{#snippet preview()}
	<div style="--laptop: 860px; display: grid; gap: 28px">
		{#each SAMPLES as [head, body] (head)}
			<Laptop><Self title={head} html={body} /></Laptop>
		{/each}
	</div>
{/snippet}

<style>
	.scrim {
		--font: 'Instrument Sans Variable', ui-sans-serif, system-ui, sans-serif;
		display: grid;
		place-items: center;
		background: var(--scrim);
	}

	.dialog {
		display: flex;
		flex-direction: column;
		inline-size: calc(520 * var(--dp));
		max-block-size: calc(760 * var(--dp));
		border-radius: calc(28 * var(--dp));
		background: var(--surface-raised);
		color: var(--text);
		box-shadow:
			0 0 0 1px var(--border),
			0 calc(24 * var(--dp)) calc(48 * var(--dp)) calc(-12 * var(--dp)) #0009;
	}

	.head {
		display: flex;
		flex: none;
		align-items: flex-start;
		justify-content: space-between;
		gap: calc(12 * var(--dp));
		padding: calc(22 * var(--dp)) calc(16 * var(--dp)) 0 calc(24 * var(--dp));
	}

	h3 {
		padding-block-start: calc(2 * var(--dp));
		font: 600 calc(20 * var(--dp)) / 1.3 var(--font);
		letter-spacing: -0.01em;
		overflow-wrap: anywhere;
		text-wrap: balance;
	}

	.close {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: calc(28 * var(--dp));
		block-size: calc(28 * var(--dp));
	}

	.close :global(svg) {
		inline-size: calc(16 * var(--dp));
		block-size: calc(16 * var(--dp));
	}

	.text {
		min-block-size: 0;
		padding: 0 calc(24 * var(--dp)) calc(24 * var(--dp));
		margin-block-start: calc(16 * var(--dp));
		font: 400 calc(16 * var(--dp)) / 1.5 var(--font);
		overflow: hidden auto;
		overflow-wrap: break-word;
		scrollbar-width: none;
	}

	.text:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -2px;
	}

	.text :global(:where(p, ul, ol, img) + *) {
		margin-block-start: 0.85em;
	}

	.text :global(h3) {
		margin-block: 1.4em 0.4em;
		font: 600 calc(17 * var(--dp)) / 1.35 var(--font);
	}

	.text :global(h3:first-child) {
		margin-block-start: 0;
	}

	.text :global(:is(ul, ol)) {
		padding-inline-start: 1.4em;
	}

	.text :global(li + li) {
		margin-block-start: 0.3em;
	}

	.text :global(a) {
		color: var(--accent-text);
		font-weight: 550;
		pointer-events: none;
	}

	.text :global(img) {
		inline-size: calc(var(--width) * var(--dp));
		max-inline-size: 100%;
		block-size: auto;
		border-radius: calc(14 * var(--dp));
	}

	.empty {
		opacity: 0.5;
	}

	.ok {
		display: grid;
		flex: none;
		place-items: center;
		align-self: end;
		block-size: calc(36 * var(--dp));
		padding-inline: calc(16 * var(--dp));
		margin: 0 calc(24 * var(--dp)) calc(24 * var(--dp));
		border-radius: calc(10 * var(--dp));
		background: var(--accent);
		color: var(--on-accent);
		font: 600 calc(14 * var(--dp)) / 1 var(--font);
	}
</style>
