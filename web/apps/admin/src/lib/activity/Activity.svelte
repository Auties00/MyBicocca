<script lang="ts" module>
	export { preview };

	const PAGE = 40;
</script>

<script lang="ts">
	import type { Deed, Edited, Recording } from '@mybicocca/lab-server/protocol';
	import IconSupport from '~icons/material-symbols/badge-outline';
	import IconMap from '~icons/material-symbols/map-outline';
	import IconAnnouncement from '~icons/material-symbols/campaign-outline';
	import IconPhone from '~icons/material-symbols/smartphone-outline';
	import IconRecording from '~icons/material-symbols/directions-walk';
	import IconPerson from '~icons/material-symbols/group-outline';
	import { ApiError } from '#lib/api.ts';
	import { demoDeeds } from '#lib/app/demo.ts';
	import { demoRecordings } from '#lib/lab/demo.ts';
	import { nameIn, type Crowd } from '#lib/people/crowd.ts';
	import { demoCrowd } from '#lib/people/demo.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { clockTime, dayOf } from '#lib/when.ts';
	import Self from './Activity.svelte';
	import { entries, type Entry } from './deeds.ts';

	interface Props {
		crowd: Pick<Crowd, 'profiles' | 'account'>;
		deeds: () => Promise<Deed[]>;
		/** What changed on the maps this person may see, by building. */
		edited: () => Promise<ReadonlyMap<string, Edited[]>>;
		/** The recordings they may see, by building. */
		sent: () => Promise<ReadonlyMap<string, Recording[]>>;
	}

	let { crowd, deeds, edited, sent }: Props = $props();

	let found =
		$state.raw<[Deed[], ReadonlyMap<string, Edited[]>, ReadonlyMap<string, Recording[]>]>();
	let problem = $state<string>();
	let many = $state(PAGE);

	async function load() {
		try {
			found = await Promise.all([deeds(), edited(), sent()]);
			problem = undefined;
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			problem = e.message;
		}
	}

	// Whenever the others are asked for again, someone may have done something.
	$effect(() => {
		void crowd.profiles;
		void load();
	});

	const all = $derived(found && entries(found[0], found[1], crowd.profiles, found[2]));
	const days = $derived([...Map.groupBy(all?.slice(0, many) ?? [], (e) => dayOf(e.atMs))]);

	const ICONS: Partial<Record<Entry['about'], typeof IconMap>> = {
		map: IconMap,
		recordings: IconRecording,
		phones: IconPhone,
		people: IconPerson,
		support: IconSupport,
		announcements: IconAnnouncement
	};
</script>

<div class="page">
	<header>
		<h1>Activity</h1>
		<p>Who did what here, on the pages that are open to you.</p>
	</header>

	{#if problem}
		<p class="problem" role="alert">
			{all ? 'This may be out of date' : "This didn't load"}: {problem}.
		</p>
	{/if}

	{#each days as [day, some] (day)}
		<section>
			<h2>{day}</h2>
			<ul role="list">
				{#each some as { atMs, by, about, text }, i (i)}
					{@const Icon = ICONS[about] ?? IconMap}
					{@const person = crowd.profiles.get(by)}
					<li>
						<Avatar
							id={by}
							name={nameIn(crowd.profiles, by)}
							device={!person && !by.includes('@')}
							picture={person?.picture ? crowd.account.pictureUrl(person.picture) : undefined}
							size={30}
						/>
						<p><b>{nameIn(crowd.profiles, by)}</b> {text}</p>
						<Icon aria-hidden="true" />
						<time class="figures" datetime={new Date(atMs).toISOString()}>{clockTime(atMs)}</time>
					</li>
				{/each}
			</ul>
		</section>
	{:else}
		{#if all}
			<p class="empty">Nothing yet. It starts with what people do from now on.</p>
		{:else if !problem}
			<div class="ghost" aria-busy="true" aria-label="Loading"></div>
		{/if}
	{/each}
	{#if all && all.length > many}
		<div class="further"><Button onclick={() => (many += PAGE)}>Show earlier</Button></div>
	{/if}
</div>

{#snippet preview()}
	{@const changes: Edited[] = [
		{ atMs: Date.now() - 5_400_000, by: 'ada@example.org', kind: 'beacon', count: 12 },
		{ atMs: Date.now() - 5_400_000, by: 'ada@example.org', kind: 'line', count: 1 },
		{ atMs: Date.now() - 200_000_000, by: 'Phone A', kind: 'checkpoint', count: 3 }
	]}
	{#each [demoDeeds(), []] as some, i (i)}
		<div style="margin-inline: -24px; padding: 24px; background: var(--bg)">
			<Self
				crowd={demoCrowd()}
				deeds={() => Promise.resolve(some)}
				edited={() => Promise.resolve(new Map(some.length > 0 ? [['Demo', changes]] : []))}
				sent={() => Promise.resolve(new Map(some.length > 0 ? [['Demo', demoRecordings()]] : []))}
			/>
		</div>
	{/each}
{/snippet}

<style>
	.page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 22px;
		inline-size: min(780px, 100%);
		margin-inline: auto;
	}

	h1 {
		font: var(--type-title-l);
	}

	h2 {
		margin: 0 0 10px 4px;
		font: var(--type-title-s);
	}

	p,
	time {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	header p {
		margin-block-start: 4px;
	}

	b {
		color: var(--text);
		font: var(--type-ui-strong);
	}

	.problem {
		color: var(--danger);
	}

	ul {
		padding: 4px 18px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	li {
		display: grid;
		grid-template-columns: 30px minmax(0, 1fr) 18px 40px;
		align-items: center;
		gap: 14px;
		min-block-size: 50px;
		padding-block: 8px;
	}

	li + li {
		border-block-start: 1px solid var(--border);
	}

	li p {
		overflow-wrap: anywhere;
		text-wrap: pretty;
	}

	li > :global(svg) {
		inline-size: 20px;
		block-size: 20px;
		color: var(--text-muted);
	}

	.empty {
		padding: 40px 20px;
		text-align: center;
	}

	.further {
		justify-self: center;
	}

	.ghost {
		block-size: 240px;
		border-radius: var(--r-lg);
		background: var(--surface);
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
