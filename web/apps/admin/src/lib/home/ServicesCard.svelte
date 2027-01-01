<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import IconQuiet from '~icons/material-symbols/bedtime';
	import IconGood from '~icons/material-symbols/check';
	import IconBad from '~icons/material-symbols/warning';
	import { resolve } from '$app/paths';
	import { demoInsights } from '#lib/app/demo.ts';
	import type { Insights } from '#lib/app/source.svelte.ts';
	import { fineShare, PLATFORM_NAMES, shareColor } from '#lib/app/words.ts';
	import ShapeBadge from '#lib/ui/ShapeBadge.svelte';
	import Ghost from './Ghost.svelte';
	import HomeTile from './HomeTile.svelte';
	import Pulse from './Pulse.svelte';
	import { broke, overall, worstShare } from './services.ts';
	import Self from './ServicesCard.svelte';

	/** Whether the university's services work, and the app itself. */
	let { insights }: { insights: Pick<Insights, 'services' | 'crashes' | 'webErrors'> } = $props();

	const { services, crashes, webErrors } = $derived(insights);
	const all = $derived(services.found && overall(services.found));
	const worst = $derived(crashes.found && worstShare(crashes.found));
	const broken = $derived(broke(crashes.found, webErrors.found));

	const EMBLEMS = {
		good: { shape: 'cookie9', icon: IconGood },
		quiet: { shape: 'cookie6', icon: IconQuiet },
		bad: { shape: 'softBurst', icon: IconBad }
	} as const;
</script>

<HomeTile look={all?.mood ?? 'quiet'} title="Services" page="/(site)/app/services">
	{#if all}
		<div class={['state', all.mood]}>
			<span class="emblem"><ShapeBadge {...EMBLEMS[all.mood]} size={52} /></span>
			<div>
				<h3>{all.title}</h3>
				<p class="figures">{all.detail}</p>
			</div>
		</div>
		{#if all.bars.length > 0}
			<div class="pulse"><Pulse bars={all.bars} ends={all.ends} mood={all.mood} /></div>
		{/if}
	{:else if services.unconnected}
		<p>The usage data that tells isn't connected yet.</p>
	{:else if services.problem}
		<p>They can't be shown: {services.problem}.</p>
	{:else}
		<Ghost label="Loading the services" height={130} />
	{/if}

	{#if worst || broken || crashes.problem}
		<a class="crashes figures" href={resolve('/(site)/app/crashes')}>
			{#if worst}
				<span>
					<b style:color={shareColor(worst.share)}>{fineShare(worst.share)}</b>
					crash-free{worst.platform === 'android' ? '' : ` on ${PLATFORM_NAMES[worst.platform]}`}
				</span>
			{/if}
			{#if crashes.problem && !crashes.found}
				<span>
					{crashes.unconnected
						? "Crashes aren't connected yet"
						: `Crashes can't be shown: ${crashes.problem}`}
				</span>
			{/if}
			{#if broken}<span class="broken">{broken}</span>{/if}
		</a>
	{/if}
</HomeTile>

{#snippet preview()}
	<div style="display: grid; grid-template-columns: repeat(auto-fill, 340px); gap: 16px">
		{#each [undefined, 'calm', 'quiet', 'empty', 'closed', 'broken'] as const as state (state)}
			{@const some = demoInsights(state)}
			<div
				style="display: grid; min-block-size: 360px"
				{@attach () =>
					void [some.services, some.crashes, some.webErrors].forEach((s) => void s.look())}
			>
				<Self insights={some} />
			</div>
		{/each}
	</div>
{/snippet}

<style>
	.state {
		display: flex;
		align-items: center;
		gap: 14px;
	}

	.emblem {
		--icon: 24px;
		display: grid;
		transition: scale 260ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}

	.good {
		--shape: #15462b;
		--ring: var(--success);
		--ink: var(--success);
	}

	.quiet {
		--shape: #381e29;
		--ring: #c8a2a9;
		--ink: var(--text);
	}

	.bad {
		--shape: #5e2210;
		--ring: var(--danger);
		--ink: var(--danger);
	}

	/* A triangle looks centred a little above its middle. */
	.bad .emblem :global(.icon) {
		translate: 0 -1px;
	}

	h3 {
		color: var(--text);
		font: var(--type-title-s);
	}

	h3 + p {
		margin-block-start: 1px;
		text-wrap: pretty;
	}

	.pulse {
		display: grid;
		flex: 1;
		min-block-size: 68px;
		max-block-size: 88px;
		margin-block-start: auto;
	}

	/* Above the link of the card, as it opens another page. */
	.crashes {
		position: relative;
		z-index: 2;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 12px;
		margin: auto -20px -20px;
		padding: 12px 20px 18px;
		color: inherit;
		text-decoration: none;
	}

	.crashes::before {
		content: '';
		position: absolute;
		inset: 0 20px auto;
		border-block-start: 1px solid color-mix(in srgb, var(--text) 10%, transparent);
	}

	.crashes b {
		margin-inline-end: 3px;
		font: 700 1.125rem / 1.34 var(--font-ui);
	}

	.broken {
		text-wrap: balance;
	}

	.crashes:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -4px;
		border-radius: 12px 12px 24px 24px;
	}

	@media (hover: hover) {
		:global(.opens:hover) .emblem {
			scale: 1.05;
		}

		.crashes:hover {
			color: var(--text);
		}
	}

	@media (max-width: 760px) {
		.crashes {
			margin: auto -16px -16px;
			padding: 12px 16px 14px;
		}

		.crashes::before {
			inset-inline: 16px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.emblem {
			transition: none;
		}
	}
</style>
