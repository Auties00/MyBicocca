<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import IconMerge from '~icons/material-symbols/merge';
	import Again from '#lib/ui/Again.svelte';
	import type { Figure } from '#lib/ui/figure.ts';
	import Ghost from '#lib/ui/Ghost.svelte';
	import PageHead from '#lib/ui/PageHead.svelte';
	import { demoPulls } from './demo.ts';
	import { REPOSITORY_URL, stateOf } from './github.ts';
	import PullRow from './PullRow.svelte';
	import { watching, type Pulls } from './pulls.svelte.ts';
	import Self from './Pulls.svelte';

	let { pulls }: { pulls: Pulls } = $props();

	$effect(() => watching(pulls, { pages: true }));

	const figures = $derived.by((): Figure[] => {
		const all = pulls.list ?? [];
		const drafts = all.filter((p) => p.draft).length;
		const failed = all.filter((p) => stateOf(pulls.runs(p) ?? []) === 'failed').length;
		return [
			{ value: `${all.length - drafts}`, text: 'ready to review' },
			{ value: `${drafts}`, text: drafts === 1 ? 'draft' : 'drafts' },
			...(failed > 0
				? [{ value: `${failed}`, text: 'with a failed check', color: 'var(--danger)' }]
				: [])
		];
	});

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
	<PageHead
		look="pulls"
		icon={IconMerge}
		shape="puffyDiamond"
		title="Pull requests"
		figures={pulls.list ? figures : pulls.problem ? [] : null}
	>
		{#snippet about()}
			Everything open on <a href="{REPOSITORY_URL}/pulls" target="_blank" rel="external noreferrer"
				>GitHub</a
			>, what its checks found, and where to try it out.
		{/snippet}
		{#snippet aside()}
			<Again
				atMs={pulls.atMs}
				looking={pulls.looking}
				onclick={() => void pulls.look({ asked: true, pages: true })}
			/>
		{/snippet}
	</PageHead>

	{#if pulls.problem}
		<p class="problem" role="alert">
			{pulls.list ? 'This may be out of date' : "The pull requests didn't load"}: {pulls.problem}.
		</p>
	{/if}

	{#each groups as [name, some] (name)}
		<section>
			<h2>{name} <span class="figures">{some?.length}</span></h2>
			<ul role="list" class="m-rows">
				{#each some as pull (pull.number)}
					<PullRow {pull} all={pulls.list ?? []} runs={pulls.runs(pull)} found={pulls.page(pull)} />
				{/each}
			</ul>
		</section>
	{:else}
		{#if pulls.list}
			<p class="empty">No pull request is open.</p>
		{:else if !pulls.problem}
			<Ghost label="Loading the pull requests" height={320} />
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
		--ghost: var(--surface);
		--ghost-round: var(--r-lg);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 24px;
		inline-size: min(1080px, 100%);
		margin-inline: auto;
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

	p {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.problem {
		color: var(--danger);
	}

	.empty {
		padding: 40px 20px;
		text-align: center;
	}
</style>
