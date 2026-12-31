<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Platform } from '@mybicocca/lab-server/protocol';
	import IconAgain from '~icons/material-symbols/refresh';
	import Button from '#lib/ui/Button.svelte';
	import { when } from '#lib/when.ts';
	import Self from './App.svelte';
	import Crashes from './Crashes.svelte';
	import { demoInsights } from './demo.ts';
	import Services from './Services.svelte';
	import { watching, type Insights } from './source.svelte.ts';
	import UsageView from './UsageView.svelte';

	let { insights }: { insights: Insights } = $props();

	const { services, crashes, webErrors } = $derived(insights);
	let platform = $state<Platform | null>(null);
	const all = $derived([services, crashes, webErrors, insights.usage(platform)]);
	const looking = $derived(all.some((s) => s.looking));

	$effect(() => watching(services, crashes, webErrors));
</script>

<div class="page">
	<header>
		<div>
			<h1>App</h1>
			<p>How MyBicocca does out there, as the apps themselves tell.</p>
		</div>
		<div class="again">
			{#if services.atMs > 0}<span class="figures">Checked {when(services.atMs)}</span>{/if}
			<Button
				icon={IconAgain}
				label="Check again"
				disabled={looking}
				onclick={() => all.forEach((s) => void s.look(true))}
			/>
		</div>
	</header>

	<section id="services" aria-labelledby="services-title">
		<h2 id="services-title">University services</h2>
		<Services source={services} />
	</section>
	<section id="crashes" aria-labelledby="crashes-title">
		<h2 id="crashes-title">Crashes <span>in the last 7 days</span></h2>
		<Crashes {crashes} {webErrors} />
	</section>
	<section id="usage" aria-labelledby="usage-title">
		<h2 id="usage-title">Usage</h2>
		<UsageView usage={insights.usage} bind:only={platform} />
	</section>
</div>

{#snippet preview()}
	{#each [undefined, 'closed'] as const as how (how)}
		<div style="margin-inline: -24px; padding: 24px; background: var(--bg)">
			<Self insights={demoInsights(how)} />
		</div>
	{/each}
{/snippet}

<style>
	.page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 32px;
		inline-size: min(1080px, 100%);
		margin-inline: auto;
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		justify-content: space-between;
		gap: 12px 24px;
	}

	header p {
		margin-block-start: 4px;
	}

	h1 {
		font: var(--type-title-l);
	}

	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 12px;
		scroll-margin-block-start: 24px;
	}

	h2 {
		margin-inline-start: 4px;
		font: var(--type-title-s);
	}

	h2 > span {
		margin-inline-start: 4px;
		font-weight: 500;
	}

	h2 > span,
	p,
	.again {
		color: var(--text-muted);
	}

	p,
	.again {
		font: var(--type-ui);
	}

	.again {
		display: flex;
		align-items: center;
		gap: 12px;
	}
</style>
