<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { ComponentProps, Snippet } from 'svelte';
	import IconCrash from '~icons/material-symbols/bolt-outline';
	import Again from '#lib/ui/Again.svelte';
	import PageHead from '#lib/ui/PageHead.svelte';
	import Self from './Detail.svelte';
	import { demoInsights } from './demo.ts';
	import { watching, type Source } from './source.svelte.ts';

	interface Props extends Omit<ComponentProps<typeof PageHead>, 'back' | 'aside'> {
		/** What it shows, kept fresh while it is open. */
		sources: Source<unknown>[];
		children: Snippet;
	}

	/** The frame of a page behind one of the cards under App. */
	let { sources, children, ...head }: Props = $props();

	const looking = $derived(sources.some((s) => s.looking));
	const atMs = $derived(Math.min(...sources.map((s) => s.atMs)));

	$effect(() => watching(...sources));
</script>

<div class="page">
	<PageHead {...head} back={{ page: '/(site)/app', text: 'App' }}>
		{#snippet aside()}
			<Again {atMs} {looking} onclick={() => sources.forEach((s) => void s.look(true))} />
		{/snippet}
	</PageHead>
	{@render children()}
</div>

{#snippet preview()}
	<Self
		look="fair"
		icon={IconCrash}
		shape="cookie4"
		title="Crashes"
		about="What broke in the last 7 days."
		sources={[demoInsights().crashes]}
	>
		<p>All of them.</p>
	</Self>
{/snippet}

<style>
	.page {
		--ghost: var(--surface);
		--ghost-round: var(--r-lg);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
		inline-size: min(var(--width, 1080px), 100%);
		margin-inline: auto;
	}
</style>
