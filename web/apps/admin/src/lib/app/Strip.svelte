<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Tally } from '@mybicocca/lab-server/protocol';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { everyHour } from './health.ts';
	import Self from './Strip.svelte';
	import { percent } from './words.ts';

	interface Props {
		/** One for each hour or day, the oldest first. */
		tallies: readonly Tally[];
		/** What a pointer reads about one, such as "Today, 14:00". */
		nameOf: (tally: Tally) => string;
		/** What it shows, for those who can't see it. */
		label: string;
		/** What stands below its two ends, unless something else tells. */
		ends?: readonly [string, string];
	}

	/** How much failed in each hour or day: a full column is everything. */
	let { tallies, nameOf, label, ends }: Props = $props();

	const tell = (t: Tally) =>
		`${nameOf(t)}: ` +
		(t.all === 0
			? 'no requests'
			: `${percent(t.failed, t.all)} of ${t.all.toLocaleString('en-GB')} requests failed` +
				(t.hit > 0 ? `, on ${t.hit} of ${t.installs} installs` : ''));
	/** Some requests always fail; drawing those would make every service look ill. */
	const height = (t: Tally) => {
		const share = (100 * t.failed) / (t.all || 1);
		return share < 2 ? 0 : Math.max(10, share);
	};
</script>

<figure>
	<div class="strip" role="img" aria-label={label}>
		{#each tallies as t (t.at)}
			<span class={{ none: t.all === 0 }} {@attach tooltip(() => ({ text: tell(t) }))}>
				<i style:block-size="{height(t)}%"></i>
			</span>
		{/each}
	</div>
	{#if ends}
		<figcaption aria-hidden="true"><span>{ends[0]}</span><span>{ends[1]}</span></figcaption>
	{/if}
</figure>

{#snippet preview()}
	{@const hours = everyHour([], 48).map((h, i) => ({
		...h,
		all: i % 19 === 3 ? 0 : 200,
		failed: i > 45 ? 130 : i % 11 === 0 ? 30 : i % 5 === 0 ? 2 : 0,
		installs: 40,
		hit: i > 45 ? 31 : 1
	}))}
	<div style="inline-size: 380px">
		<Self
			tallies={hours}
			nameOf={() => 'Then'}
			label="Failed requests"
			ends={['2 days ago', 'now']}
		/>
	</div>
{/snippet}

<style>
	.strip {
		display: flex;
		block-size: var(--strip, 32px);
	}

	/* Without gaps between them, so that the pointer always finds one. */
	.strip > span {
		display: flex;
		flex: 1;
		align-items: end;
		overflow: clip;
		border: 0 solid transparent;
		border-inline-width: 1px;
		border-radius: 4px;
		background: var(--track) padding-box;
	}

	.strip > .none {
		background: none;
	}

	.none::after {
		content: '';
		flex: 1;
		block-size: 3px;
		border-radius: 2px;
		background: var(--track);
	}

	.none > i {
		display: none;
	}

	.strip > span:hover {
		background-color: var(--border-strong);
	}

	i {
		flex: 1;
		border-start-start-radius: 3px;
		border-start-end-radius: 3px;
		background: var(--danger-solid);
	}

	figcaption {
		display: flex;
		justify-content: space-between;
		margin-block-start: 3px;
		padding-inline: 1px;
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
