<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import IconAgain from '~icons/material-symbols/refresh';
	import Button from '#lib/ui/Button.svelte';
	import { when } from '#lib/when.ts';
	import { demoPulls } from './demo.ts';
	import { REPOSITORY_URL } from './github.ts';
	import PullRow from './PullRow.svelte';
	import { watching, type Pulls } from './pulls.svelte.ts';
	import Self from './Pulls.svelte';

	let { pulls }: { pulls: Pulls } = $props();

	$effect(() => watching(pulls, { pages: true }));

	const groups = $derived(
		(
			[
				['Ready to review', pulls.list?.filter((p) => !p.draft)],
				['Drafts', pulls.list?.filter((p) => p.draft)]
			] as const
		).filter(([, some]) => some && some.length > 0)
	);
</script>

<div class="page">
	<header>
		<div>
			<h1>Pull requests</h1>
			<p>
				Everything open on <a
					href="{REPOSITORY_URL}/pulls"
					target="_blank"
					rel="external noreferrer">GitHub</a
				>, what its checks found, and where to try it out.
			</p>
		</div>
		<div class="again">
			{#if pulls.atMs > 0}<span class="figures">Checked {when(pulls.atMs)}</span>{/if}
			<Button
				icon={IconAgain}
				label="Check again"
				disabled={pulls.looking}
				onclick={() => void pulls.look({ asked: true, pages: true })}
			/>
		</div>
	</header>

	{#if pulls.problem}
		<p class="problem" role="alert">
			{pulls.list ? 'This may be out of date' : "The pull requests didn't load"}: {pulls.problem}.
		</p>
	{/if}

	{#each groups as [name, some] (name)}
		<section>
			<h2>{name} <span class="figures">{some?.length}</span></h2>
			<ul role="list" class="sheet">
				{#each some as pull (pull.number)}
					<PullRow {pull} all={pulls.list ?? []} runs={pulls.runs(pull)} found={pulls.page(pull)} />
				{/each}
			</ul>
		</section>
	{:else}
		{#if pulls.list}
			<p class="empty">No pull request is open.</p>
		{:else if !pulls.problem}
			<div class="sheet ghost" aria-busy="true" aria-label="Loading the pull requests"></div>
		{/if}
	{/each}
</div>

{#snippet preview()}
	{#each [demoPulls(), demoPulls({ none: true }), demoPulls({ fails: true })] as one, i (i)}
		<div style="margin-inline: -24px; padding: 24px; background: var(--bg)">
			<Self pulls={one} />
		</div>
	{/each}
{/snippet}

<style>
	.page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 24px;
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

	h2 {
		margin: 0 0 10px 4px;
		font: var(--type-title-s);
	}

	h2 > span {
		margin-inline-start: 4px;
		color: var(--text-muted);
		font-weight: 500;
	}

	p,
	.again {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	p a {
		color: var(--text);
		text-underline-offset: 3px;
	}

	.again {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.problem {
		color: var(--danger);
	}

	.sheet {
		padding: 6px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	.sheet > :global(li + li) {
		border-block-start: 1px solid var(--border);
	}

	.empty {
		padding: 40px 20px;
		text-align: center;
	}

	.ghost {
		block-size: 320px;
		animation: wait 1.2s ease-in-out infinite alternate;
	}

	@keyframes wait {
		to {
			opacity: 0.55;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.ghost {
			animation: none;
		}
	}
</style>
