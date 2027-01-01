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
	import IconActivity from '~icons/material-symbols/history';
	import { AREAS } from '@mybicocca/lab-server/rights';
	import { ApiError } from '#lib/api.ts';
	import { demoDeeds } from '#lib/app/demo.ts';
	import { demoRecordings } from '#lib/lab/demo.ts';
	import { nameIn, type Crowd } from '#lib/people/crowd.ts';
	import { AREA_TEXTS } from '#lib/people/areas.ts';
	import { demoCrowd } from '#lib/people/demo.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Ghost from '#lib/ui/Ghost.svelte';
	import PageHead from '#lib/ui/PageHead.svelte';
	import ShapeBadge from '#lib/ui/ShapeBadge.svelte';
	import type { ShapeName } from '#lib/ui/shapes.ts';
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
	/** Only what someone changed in one of the areas. */
	let only = $state<Entry['about'] | null>(null);
	const areas = $derived(AREAS.filter((area) => all?.some((e) => e.about === area)));
	const shown = $derived(only ? all?.filter((e) => e.about === only) : all);
	const days = $derived([...Map.groupBy(shown?.slice(0, many) ?? [], (e) => dayOf(e.atMs))]);

	function choose(next: typeof only) {
		only = next;
		many = PAGE;
	}

	const WEEK_MS = 7 * 86_400_000;
	const figures = $derived([
		{
			value: `${all?.filter((e) => dayOf(e.atMs) === dayOf(Date.now())).length ?? 0}`,
			text: 'today'
		},
		{
			value: `${all?.filter((e) => Date.now() - e.atMs < WEEK_MS).length ?? 0}`,
			text: 'in 7 days'
		}
	]);

	const LOOKS: Partial<Record<Entry['about'], { icon: typeof IconMap; shape: ShapeName }>> & {
		map: { icon: typeof IconMap; shape: ShapeName };
	} = {
		map: { icon: IconMap, shape: 'clover4' },
		recordings: { icon: IconRecording, shape: 'cookie6' },
		phones: { icon: IconPhone, shape: 'cookie4' },
		people: { icon: IconPerson, shape: 'flower' },
		support: { icon: IconSupport, shape: 'pentagon' },
		announcements: { icon: IconAnnouncement, shape: 'sunny' }
	};
</script>

<div class="page">
	<PageHead
		look="activity"
		icon={IconActivity}
		shape="clover8"
		title="Activity"
		about="Who did what here, on the pages that are open to you."
		figures={all ? figures : problem ? [] : null}
	>
		{#snippet filter()}
			{#if areas.length > 1}
				<div class="areas" role="group" aria-label="Only changes to">
					<button class="m-filter" aria-pressed={only === null} onclick={() => choose(null)}>
						All
					</button>
					{#each areas as area (area)}
						{@const { icon: Icon } = LOOKS[area] ?? LOOKS.map}
						<button
							class="m-filter"
							aria-pressed={only === area}
							onclick={() => choose(only === area ? null : area)}
						>
							<Icon aria-hidden="true" />{AREA_TEXTS[area].name}
						</button>
					{/each}
				</div>
			{/if}
		{/snippet}
	</PageHead>

	{#if problem}
		<p class="problem" role="alert">
			{all ? 'This may be out of date' : "This didn't load"}: {problem}.
		</p>
	{/if}

	{#each days as [day, some] (day)}
		<section>
			<h2>{day}</h2>
			<ul role="list" class="m-rows">
				{#each some as { atMs, by, about, text }, i (i)}
					{@const person = crowd.profiles.get(by)}
					<li>
						<span class="face">
							<Avatar
								id={by}
								name={nameIn(crowd.profiles, by)}
								device={!person && !by.includes('@')}
								picture={person?.picture ? crowd.account.pictureUrl(person.picture) : undefined}
								size={42}
							/>
							<span class="kind"><ShapeBadge {...LOOKS[about] ?? LOOKS.map} size={24} /></span>
						</span>
						<p><b>{nameIn(crowd.profiles, by)}</b> {text}</p>
						<time class="figures" datetime={new Date(atMs).toISOString()}>{clockTime(atMs)}</time>
					</li>
				{/each}
			</ul>
		</section>
	{:else}
		{#if all}
			<p class="empty">Nothing yet. It starts with what people do from now on.</p>
		{:else if !problem}
			<Ghost label="Loading" height={240} />
		{/if}
	{/each}
	{#if shown && shown.length > many}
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
		--ghost: var(--surface);
		--ghost-round: var(--r-lg);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 22px;
		inline-size: min(860px, 100%);
		margin-inline: auto;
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

	.areas {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.areas :global(svg) {
		inline-size: 16px;
		block-size: 16px;
	}

	b {
		color: var(--text);
		font: var(--type-ui-strong);
	}

	.problem {
		color: var(--danger);
	}

	li {
		display: grid;
		grid-template-columns: 46px minmax(0, 1fr) auto;
		align-items: center;
		gap: 16px;
		min-block-size: 64px;
		padding: 10px 20px 10px 14px;
	}

	.face {
		position: relative;
		display: grid;
		justify-self: start;
	}

	/* What was changed, on the picture of who changed it. */
	.kind {
		--shape: var(--container);
		--ring: var(--surface);
		--icon: 14px;
		position: absolute;
		inset: auto -7px -5px auto;
		display: grid;
	}

	li p {
		overflow-wrap: anywhere;
		text-wrap: pretty;
	}

	.empty {
		padding: 40px 20px;
		text-align: center;
	}

	.further {
		justify-self: center;
	}
</style>
