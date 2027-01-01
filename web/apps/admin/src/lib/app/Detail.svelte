<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import IconBack from '~icons/material-symbols/arrow-back';
	import IconAgain from '~icons/material-symbols/refresh';
	import Button from '#lib/ui/Button.svelte';
	import { when } from '#lib/when.ts';
	import Self from './Detail.svelte';
	import { demoInsights } from './demo.ts';
	import { watching, type Source } from './source.svelte.ts';

	interface Props {
		title: string;
		/** What these numbers are, in a sentence. */
		about: string;
		/** What it shows, kept fresh while it is open. */
		sources: Source<unknown>[];
		children: Snippet;
	}

	/** The frame of a page behind one of the tiles under App. */
	let { title, about, sources, children }: Props = $props();

	const looking = $derived(sources.some((s) => s.looking));
	const atMs = $derived(Math.min(...sources.map((s) => s.atMs)));

	$effect(() => watching(...sources));
</script>

<div class="page">
	<header>
		<a class="back" href={resolve('/(site)/app')}><IconBack aria-hidden="true" /> App</a>
		<div>
			<h1>{title}</h1>
			<p>{about}</p>
		</div>
		<div class="again">
			{#if atMs > 0}<span class="figures">Checked {when(atMs)}</span>{/if}
			<Button
				icon={IconAgain}
				label="Check again"
				disabled={looking}
				onclick={() => sources.forEach((s) => void s.look(true))}
			/>
		</div>
	</header>
	{@render children()}
</div>

{#snippet preview()}
	<Self title="Crashes" about="What broke in the last 7 days." sources={[demoInsights().crashes]}>
		<p>All of them.</p>
	</Self>
{/snippet}

<style>
	.page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
		inline-size: min(var(--width, 1080px), 100%);
		margin-inline: auto;
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		justify-content: space-between;
		gap: 6px 24px;
		margin-block-end: 6px;
	}

	.back {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: 6px;
		min-block-size: 32px;
		margin-inline-start: -10px;
		padding-inline: 8px 12px;
		border-radius: 10px;
		color: var(--text-muted);
		font: var(--type-ui-strong);
		text-decoration: none;
	}

	.back:hover {
		background: var(--surface-hover);
		color: var(--text);
	}

	.back > :global(svg) {
		inline-size: 20px;
		block-size: 20px;
	}

	/* The way back has the first line for itself. */
	header::before {
		content: '';
		order: 1;
		flex-basis: 100%;
	}

	header > div {
		order: 2;
	}

	h1 {
		font: var(--type-title-l);
	}

	p {
		max-inline-size: 70ch;
		margin-block-start: 4px;
		text-wrap: pretty;
	}

	p,
	.again {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.again {
		display: flex;
		align-items: center;
		gap: 12px;
	}
</style>
