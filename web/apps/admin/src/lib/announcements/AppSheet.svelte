<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import Self from './AppSheet.svelte';
	import Phone from './Phone.svelte';
	import { sized } from './picture.ts';
	import { SAMPLES } from './samples.ts';

	interface Props {
		title: string;
		/** Written by the shared format, so it is safe to show. */
		html: string;
	}

	/** How the Android app shows an announcement: with the measures of AnnouncementSheet.kt. */
	let { title, html }: Props = $props();
</script>

<div class="scrim">
	<div class="sheet">
		<span class="handle"></span>
		<h3 class={{ empty: !title }}>{title || 'Title'}</h3>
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
	<div style="--phone: 640px; display: flex; flex-wrap: wrap; gap: 20px">
		{#each SAMPLES as [head, body] (head)}
			<Phone><Self title={head} html={body} /></Phone>
		{/each}
	</div>
{/snippet}

<style>
	.scrim {
		display: grid;
		align-items: end;
		background: #00000052;
	}

	.sheet {
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
		max-block-size: 90cqh;
		border-radius: calc(28 * var(--dp)) calc(28 * var(--dp)) 0 0;
		background: var(--app-surface-container-low);
		color: var(--app-on-surface);
	}

	.handle {
		flex: none;
		inline-size: calc(32 * var(--dp));
		block-size: calc(4 * var(--dp));
		margin: calc(22 * var(--dp)) auto;
		border-radius: calc(2 * var(--dp));
		background: var(--app-on-surface-variant);
	}

	h3 {
		flex: none;
		padding-inline: calc(24 * var(--dp));
		font: 600 calc(22 * var(--dp)) / calc(28 * var(--dp)) var(--font-ui);
		text-wrap: wrap;
		overflow-wrap: anywhere;
	}

	.text {
		min-block-size: 0;
		margin-block-start: calc(12 * var(--dp));
		padding-inline: calc(24 * var(--dp));
		font: 400 calc(14 * var(--dp)) / calc(22 * var(--dp)) var(--font-ui);
		letter-spacing: calc(0.25 * var(--dp));
		overflow: hidden auto;
		overflow-wrap: anywhere;
		scrollbar-width: none;
	}

	.text:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -2px;
	}

	.text :global(* + *) {
		margin-block-start: calc(12 * var(--dp));
	}

	.text :global(:where(strong, em, u, a, br)) {
		margin: 0;
	}

	.text :global(h3) {
		font: 600 calc(16 * var(--dp)) / calc(24 * var(--dp)) var(--font-ui);
	}

	.text :global(* + h3) {
		margin-block-start: calc(20 * var(--dp));
	}

	.text :global(:is(ul, ol)) {
		padding-inline-start: calc(24 * var(--dp));
	}

	.text :global(li + li) {
		margin-block-start: calc(4 * var(--dp));
	}

	.text :global(a) {
		color: var(--app-primary);
		font-weight: 600;
		pointer-events: none;
	}

	.text :global(img) {
		inline-size: calc(var(--width) * var(--dp));
		max-inline-size: 100%;
		block-size: auto;
		border-radius: calc(16 * var(--dp));
	}

	.empty {
		opacity: 0.5;
	}

	.ok {
		display: grid;
		flex: none;
		place-items: center;
		block-size: calc(52 * var(--dp));
		/* The bar at the bottom of the screen is 24 tall. */
		margin: calc(16 * var(--dp)) calc(24 * var(--dp)) calc(32 * var(--dp));
		border-radius: calc(26 * var(--dp));
		background: var(--app-primary);
		color: #fff;
		font: 600 calc(14 * var(--dp)) / 1 var(--font-ui);
	}
</style>
