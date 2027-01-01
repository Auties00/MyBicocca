<script lang="ts" module>
	export { preview };

	const MOST = 5;
</script>

<script lang="ts">
	import { entries, type Entry } from '#lib/activity/deeds.ts';
	import { demoDeeds } from '#lib/app/demo.ts';
	import { demoRecordings } from '#lib/lab/demo.ts';
	import { nameIn, type Crowd } from '#lib/people/crowd.ts';
	import { demoCrowd } from '#lib/people/demo.ts';
	import { shortly } from '#lib/when.ts';
	import Self from './ActivityCard.svelte';
	import Ghost from '#lib/ui/Ghost.svelte';
	import Face from './HomeFace.svelte';
	import Card from '#lib/ui/Card.svelte';

	interface Props {
		crowd: Pick<Crowd, 'profiles' | 'account'>;
		/** The newest first; undefined while they are loaded. */
		done: readonly Entry[] | undefined;
		problem?: string;
	}

	/** What people and phones did here last. */
	let { crowd, done, problem }: Props = $props();
</script>

<Card look="activity" title="Activity" note="Latest changes" page="/(site)/activity">
	{#if done && done.length > 0}
		<ul role="list" class={{ few: done.length < MOST }}>
			{#each done.slice(0, MOST) as { atMs, by, text }, i (i)}
				{@const device = !crowd.profiles.has(by) && !by.includes('@')}
				<li>
					<Face {crowd} login={by} {device} size={30} named />
					<p><b>{nameIn(crowd.profiles, by)}</b> {text}</p>
					<time class="figures" datetime={new Date(atMs).toISOString()}>{shortly(atMs)}</time>
				</li>
			{/each}
		</ul>
	{:else if done}
		<p>Nothing yet. It starts with what people do from now on.</p>
	{:else if problem}
		<p>It can't be shown: {problem}.</p>
	{:else}
		<Ghost label="Loading the activity" height={220} plain />
	{/if}
</Card>

{#snippet preview()}
	{@const us = demoCrowd()}
	{@const sent = new Map([['Demo', demoRecordings()]])}
	<div style="display: grid; gap: 16px; max-inline-size: 460px">
		<Self crowd={us} done={entries(demoDeeds(), new Map(), us.profiles, sent)} />
		<Self crowd={us} done={[]} />
		<Self crowd={us} done={undefined} problem="the server can't be reached" />
	</div>
{/snippet}

<style>
	ul {
		display: grid;
		flex: 1;
		align-content: space-evenly;
		gap: 10px;
	}

	.few {
		align-content: start;
	}

	li {
		display: grid;
		grid-template-columns: 30px minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
	}

	li > p {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow-wrap: anywhere;
	}
</style>
