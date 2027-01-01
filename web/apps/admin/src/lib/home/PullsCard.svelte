<script lang="ts" module>
	export { preview };

	const MOST = 5;
</script>

<script lang="ts">
	import { resolve } from '$app/paths';
	import { demoPulls } from '#lib/pulls/demo.ts';
	import { stateOf } from '#lib/pulls/github.ts';
	import type { Pulls } from '#lib/pulls/pulls.svelte.ts';
	import StateIcon from '#lib/pulls/StateIcon.svelte';
	import { briefly } from '#lib/when.ts';
	import Ghost from '#lib/ui/Ghost.svelte';
	import Card from '#lib/ui/Card.svelte';
	import Self from './PullsCard.svelte';

	/** The pull requests that changed last. */
	let { pulls }: { pulls: Pulls } = $props();

	const open = $derived(pulls.list ?? []);
	const drafts = $derived(open.filter((p) => p.draft).length);
</script>

<Card
	look="pulls"
	title="Pull requests"
	note={pulls.list && open.length > 0
		? `${open.length} open, ${open.length - drafts} ready`
		: undefined}
	page="/(site)/pulls"
>
	{#if pulls.problem}<p>{pulls.problem}.</p>{/if}
	{#if open.length > 0}
		<ul role="list" class={{ few: open.length < MOST }}>
			{#each open.slice(0, MOST) as p (p.number)}
				{@const runs = pulls.runs(p)}
				<li>
					<a href="{resolve('/(site)/pulls')}#pull-{p.number}">
						<StateIcon state={runs && stateOf(runs)} size={20} />
						<span class="text">
							<b>{p.title}</b>
							<span>{p.author}, {briefly(p.updatedAtMs)}</span>
						</span>
						<span class="number figures">{p.draft ? 'draft ' : ''}#{p.number}</span>
					</a>
				</li>
			{/each}
		</ul>
	{:else if pulls.list}
		<p>None is open.</p>
	{:else if !pulls.problem}
		<Ghost label="Loading the pull requests" height={220} plain />
	{/if}
</Card>

{#snippet preview()}
	<div style="display: grid; gap: 16px; max-inline-size: 570px">
		{#each [demoPulls(), demoPulls({ none: true })] as some, i (i)}
			<div {@attach () => void some.look()}><Self pulls={some} /></div>
		{/each}
	</div>
{/snippet}

<style>
	ul {
		display: grid;
		flex: 1;
		align-content: space-evenly;
		margin: -4px -10px -8px;
	}

	.few {
		align-content: start;
	}

	/* Above the link of the card, as each opens its own pull request. */
	a {
		position: relative;
		z-index: 2;
		display: grid;
		grid-template-columns: 20px minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
		padding: 7px 10px;
		border-radius: 16px;
		color: inherit;
		text-decoration: none;
		transition: background-color 150ms;
	}

	.text {
		display: grid;
		gap: 1px;
		min-inline-size: 0;
	}

	b {
		overflow: hidden;
		font-size: 0.84375rem;
		line-height: 18px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.number {
		font-weight: 500;
	}

	@media (hover: hover) {
		a:hover {
			background: color-mix(in srgb, var(--on-container) 6%, transparent);
		}
	}
</style>
