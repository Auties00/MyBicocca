<script lang="ts" module>
	export { preview };

	/** The site itself is asked every half minute; how the building does changes slower. */
	const EVERY_MS = 110_000;
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import type { Deed, Device, Edited, Grid, Person } from '@mybicocca/lab-server/protocol';
	import { NO_RIGHTS, VIEWER_RIGHTS } from '@mybicocca/lab-server/rights';
	import IconCloudflare from '~icons/material-symbols/cloud-outline';
	import IconFirebase from '~icons/material-symbols/local-fire-department-outline';
	import IconGitHub from '~icons/ph/github-logo-fill';
	import IconPlay from '~icons/ph/google-play-logo-fill';
	import { ACTIVITY_AREAS, entries } from '#lib/activity/deeds.ts';
	import { ApiError, buildingApi, deeds as allDeeds } from '#lib/api.ts';
	import { DEMO_AIMED, DEMO_SILENT, demoDeeds, demoInsights } from '#lib/app/demo.ts';
	import { Source, watching as asking, type Insights } from '#lib/app/source.svelte.ts';
	import { crowdedItems, DEMO_CLASHES, demoServer } from '#lib/lab/demo.ts';
	import { demoSite } from '#lib/people/demo.ts';
	import type { Site } from '#lib/people/site.svelte.ts';
	import { demoPulls } from '#lib/pulls/demo.ts';
	import { REPOSITORY_URL } from '#lib/pulls/github.ts';
	import { watching, type Pulls } from '#lib/pulls/pulls.svelte.ts';
	import ActivityCard from './ActivityCard.svelte';
	import AppCard from './AppCard.svelte';
	import { factsOf, wallsOf, type Facts } from './facts.ts';
	import Frame from '#lib/ui/Frame.svelte';
	import Self from './Home.svelte';
	import LabsCard from './LabsCard.svelte';
	import MessageCard from './MessageCard.svelte';
	import { newsOfCrashes, newsOfLab, newsOfPeople, newsOfPulls, newsOfServices } from './news.ts';
	import NewsCard from './NewsCard.svelte';
	import PeopleCard from './PeopleCard.svelte';
	import PullsCard from './PullsCard.svelte';
	import ServicesCard from './ServicesCard.svelte';
	import SupportCard from './SupportCard.svelte';

	interface Props {
		site: Site;
		pulls: Pulls;
		insights: Insights;
		api?: typeof buildingApi;
		deeds?: () => Promise<Deed[]>;
	}

	let { site, pulls, insights, api = buildingApi, deeds = allDeeds }: Props = $props();

	const sees = $derived({
		lab: site.may('map', 'view'),
		app: site.may('insights', 'view'),
		announcements: site.may('announcements', 'view'),
		support: site.may('support', 'view'),
		pulls: site.may('pulls', 'view'),
		activity: ACTIVITY_AREAS.some((area) => site.may(area, 'view')),
		people: site.may('people', 'view')
	});
	const nothing = $derived(!Object.values(sees).includes(true));

	let facts = $state.raw<Facts[]>();
	let walls = $state.raw<ReadonlyMap<string, ReadonlyMap<string, string>>>(new Map());
	let people = $state.raw<Person[]>();
	let problem = $state<string>();
	/** What it was last asked with, and when. */
	let rights = '';
	let at = 0;
	let asked = 0;

	async function load() {
		const mine = ++asked;
		at = Date.now();
		const { buildings } = site.me;
		try {
			const found = await Promise.all([
				sees.lab ? Promise.all(buildings.map((b) => factsOf(b, api(b), site.may))) : [],
				sees.people ? site.account.people() : []
			]);
			if (mine !== asked) return;
			[facts, people] = found;
			problem = undefined;
			for (const b of sees.lab ? buildings.filter((b) => !walls.has(b)) : [])
				walls = new Map([...walls, [b, await wallsOf(api(b))]]);
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			if (mine === asked) problem = e.message;
		}
	}

	async function everywhere<T>(ask: (of: ReturnType<typeof api>) => Promise<T>) {
		const { buildings } = site.me;
		return new Map(await Promise.all(buildings.map(async (b) => [b, await ask(api(b))] as const)));
	}

	/** Each is asked for alone, so that one that fails takes nothing else with it. */
	const done = new Source<[Deed[], ReadonlyMap<string, Edited[]>]>(
		() => Promise.all([deeds(), sees.lab ? everywhere((b) => b.edited()) : new Map()]),
		EVERY_MS
	);
	const devices = new Source<Device[]>(() => site.account.devices(), EVERY_MS);
	const grids = new Source<ReadonlyMap<string, Grid[]>>(
		() => everywhere((b) => b.grids()),
		5 * EVERY_MS
	);

	$effect(() => {
		void site.profiles;
		const now = JSON.stringify(site.me.rights);
		if (now !== rights) {
			[facts, people] = [undefined, undefined];
			if (rights !== '' && sees.activity) untrack(() => void done.look(true));
		} else if (Date.now() - at < EVERY_MS) return;
		rights = now;
		void load();
	});
	$effect(() => (sees.pulls ? watching(pulls) : undefined));
	$effect(() => (sees.activity ? asking(done) : undefined));
	$effect(() => (sees.lab ? asking(grids) : undefined));
	const seesPhones = $derived(sees.lab && site.may('phones', 'view'));
	$effect(() => (seesPhones ? asking(devices) : undefined));

	const { services, crashes, webErrors, announced } = $derived(insights);
	const usage = $derived(insights.usage(null));
	$effect(() => (sees.app ? asking(services, crashes, webErrors, usage) : undefined));
	$effect(() => (sees.announcements ? asking(announced) : undefined));

	const news = $derived([
		...(sees.app ? newsOfServices(services.found ?? []) : []),
		...(sees.app ? newsOfCrashes(crashes.found ?? []) : []),
		...(facts ?? []).flatMap(newsOfLab),
		...(sees.pulls ? newsOfPulls(pulls.list ?? [], (p) => pulls.runs(p)) : []),
		...(site.may('people', 'edit') ? newsOfPeople(people ?? []) : [])
	]);
	/** Where nobody could look, so something may be wrong there. */
	const unknown = $derived(
		(
			[
				['The services', sees.app && !services.unconnected && services.problem],
				['The crashes', sees.app && !crashes.unconnected && crashes.problem],
				['The pull requests', sees.pulls && !pulls.list && pulls.problem]
			] as const
		).flatMap(([what, why]) => (why ? [[what, why] as const] : []))
	);

	const waiting = $derived(
		(sees.app && (services.atMs === 0 || crashes.atMs === 0)) ||
			((sees.lab || sees.people) && !facts && !problem) ||
			(sees.pulls && !pulls.problem && !pulls.list?.every((p) => pulls.runs(p)))
	);

	const sent = $derived(new Map((facts ?? []).map((f) => [f.building, f.recordings ?? []])));
	const activity = $derived(
		done.found && entries(done.found[0], done.found[1], site.profiles, sent)
	);

	/** The cards close up where this person doesn't see one. */
	const top = $derived(sees.app || sees.announcements);
	const columns = $derived(
		[sees.pulls && '5fr', sees.activity && '4fr', (sees.support || sees.people) && '3fr']
			.filter((c) => c !== false)
			.map((c) => `minmax(0, ${c})`)
	);

	const ELSEWHERE = [
		['Firebase', IconFirebase, 'https://console.firebase.google.com/project/mybicocca-d862b'],
		['Cloudflare', IconCloudflare, 'https://dash.cloudflare.com/'],
		['Play Console', IconPlay, 'https://play.google.com/console/'],
		['GitHub', IconGitHub, REPOSITORY_URL]
	] as const;
</script>

<div class="home">
	<h1 class="sr-only">Home</h1>
	{#if nothing}
		<div class="nothing">
			<Frame look="people" aria-labelledby="nothing">
				<h2 id="nothing">You're in, but nothing is open to you yet</h2>
				<p>
					What you can see here depends on your tags, and you have none that opens a page. Ask
					whoever invited you to give you one; this page notices by itself.
				</p>
			</Frame>
		</div>
	{:else}
		{#if problem}
			<p class="problem" role="alert">Some of this may be missing or old: {problem}.</p>
		{/if}

		<NewsCard {news} {unknown} {waiting} />

		{#if sees.lab || top}
			<div class={['first', { both: sees.lab && top }]}>
				{#if sees.lab}
					<LabsCard
						crowd={site}
						present={site.present}
						{facts}
						{walls}
						devices={seesPhones ? devices.found : undefined}
						grids={grids.found}
						failed={!!problem}
					/>
				{/if}
				{#if top}
					<div class="app">
						{#if sees.app}
							<div class="pair">
								<AppCard {usage} />
								<ServicesCard {insights} />
							</div>
						{/if}
						{#if sees.announcements}
							<MessageCard
								{announced}
								versions={sees.app ? usage.found?.versions : undefined}
								writes={site.may('announcements', 'edit')}
							/>
						{/if}
					</div>
				{/if}
			</div>
		{/if}

		{#if columns.length > 0}
			<div class="second" style:--columns={columns.join(' ')}>
				{#if sees.pulls}<PullsCard {pulls} />{/if}
				{#if sees.activity}
					<ActivityCard crowd={site} done={activity} problem={done.problem} />
				{/if}
				{#if sees.support || sees.people}
					<div class={['last', { third: columns.length === 3 }]}>
						{#if sees.support}<SupportCard />{/if}
						{#if sees.people}
							<PeopleCard
								crowd={site}
								{people}
								present={sees.lab ? site.present : undefined}
								failed={!!problem}
							/>
						{/if}
					</div>
				{/if}
			</div>
		{/if}

		{#if sees.pulls}
			<nav aria-label="Elsewhere">
				{#each ELSEWHERE as [name, Icon, url] (name)}
					<a href={url} target="_blank" rel="external noreferrer">
						<Icon aria-hidden="true" />{name}
					</a>
				{/each}
			</nav>
		{/if}
	{/if}
</div>

{#snippet preview()}
	{@const { api: busy, account } = demoServer({ items: crowdedItems(), clashes: DEMO_CLASHES })}
	{@const { api: calm } = demoServer({ clashes: [] })}
	{@const everyone = demoSite()}
	{@const all = { ...everyone, account: { ...everyone.account, devices: account.devices } }}
	{#each [[all, busy, demoPulls(), undefined], [all, calm, demoPulls( { none: true } ), 'calm'], [demoSite( { ...VIEWER_RIGHTS, insights: 'view' } ), calm, demoPulls(), 'broken'], [demoSite( { ...NO_RIGHTS, insights: 'view', announcements: 'view' } ), calm, demoPulls(), 'quiet'], [demoSite( { ...NO_RIGHTS, announcements: 'edit', support: 'view' } ), calm, demoPulls(), 'closed'], [demoSite( { ...NO_RIGHTS, pulls: 'view' } ), calm, demoPulls( { none: true } ), undefined], [demoSite( { ...NO_RIGHTS, map: 'view' } ), busy, demoPulls(), undefined], [demoSite(NO_RIGHTS), calm, demoPulls(), undefined]] as const as [who, server, some, mode], i (i)}
		<div class="one" style="margin-inline: -24px; padding: 24px; background: var(--bg)">
			<Self
				site={who}
				pulls={some}
				insights={demoInsights(mode, {
					announced: i === 0 ? DEMO_AIMED : mode === 'quiet' ? DEMO_SILENT : undefined
				})}
				api={() => server}
				deeds={() => Promise.resolve(demoDeeds())}
			/>
		</div>
	{/each}
{/snippet}

<style>
	.home {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
		inline-size: min(1480px, 100%);
		margin-inline: auto;
	}

	.nothing {
		justify-self: center;
		max-inline-size: 540px;
		margin-block-start: 10vh;
	}

	h2 {
		color: var(--text);
		font: var(--type-title-s);
	}

	.nothing p {
		font: var(--type-ui);
		text-wrap: pretty;
	}

	.problem {
		color: var(--danger);
		font: var(--type-ui);
	}

	.first,
	.app,
	.pair,
	.second,
	.last {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
	}

	/* What is left over goes to the charts, and the announcement stays as low as it is. */
	.app,
	.last {
		grid-template-rows: minmax(0, 1fr) auto;
	}

	.last {
		grid-template-rows: auto minmax(0, 1fr);
	}

	/* Alone in its column. */
	.app > :global(:only-child),
	.last > :global(:only-child) {
		grid-row: 1 / -1;
		align-self: start;
	}

	.app > .pair:only-child,
	.last > :global(.people:only-child) {
		align-self: stretch;
	}

	/* Where the plan has the whole width it would fill the window too. */
	.first {
		--highest: 42dvh;
	}

	.pair {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.second {
		grid-template-columns: var(--columns);
	}

	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		padding-block-start: 4px;
	}

	nav a {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-block-size: 38px;
		padding-inline: 14px 16px;
		border: 1px solid #2e151b;
		border-radius: 14px;
		background: var(--surface);
		color: var(--text-muted);
		font: var(--type-ui-strong);
		text-decoration: none;
		transition:
			background-color 150ms,
			border-color 150ms,
			color 150ms;
	}

	nav a > :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	@media (hover: hover) {
		nav a:hover {
			border-color: #4b232d;
			background: var(--surface-raised);
			color: var(--text);
		}
	}

	@media (min-width: 1280px) {
		.first.both {
			--highest: 58dvh;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (max-width: 1279px) {
		.second {
			grid-template-columns: repeat(auto-fit, minmax(min(360px, 100%), 1fr));
		}
	}

	/* Below the other two, which fill their row. */
	@media (min-width: 801px) and (max-width: 1279px) {
		.last.third {
			grid-column: 1 / -1;
			grid-template: auto / repeat(auto-fit, minmax(300px, 1fr));
		}
	}

	@media (max-width: 640px) {
		.pair {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
