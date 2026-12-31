<script lang="ts" module>
	export { preview };

	/** The site itself is asked every half minute; how the building does changes slower. */
	const EVERY_MS = 110_000;
	const FACES = 7;
	const ROWS = 6;
</script>

<script lang="ts">
	import type { Announced, Person } from '@mybicocca/lab-server/protocol';
	import { NO_RIGHTS, VIEWER_RIGHTS } from '@mybicocca/lab-server/rights';
	import { resolve } from '$app/paths';
	import IconGo from '~icons/material-symbols/arrow-forward';
	import IconClash from '~icons/material-symbols/call-merge';
	import IconBattery from '~icons/material-symbols/battery-alert-outline';
	import IconFine from '~icons/material-symbols/check-circle';
	import IconCloudflare from '~icons/material-symbols/cloud-outline';
	import IconDoubled from '~icons/material-symbols/content-copy-outline';
	import IconFirebase from '~icons/material-symbols/local-fire-department-outline';
	import IconCrash from '~icons/material-symbols/bolt-outline';
	import IconAnnouncement from '~icons/material-symbols/campaign-outline';
	import IconService from '~icons/material-symbols/power-plug-off-outline';
	import IconGitHub from '~icons/ph/github-logo-fill';
	import IconPull from '~icons/material-symbols/pull-request-outline';
	import IconPlay from '~icons/ph/google-play-logo-fill';
	import IconApproval from '~icons/material-symbols/back-hand-outline';
	import IconUnknown from '~icons/material-symbols/question-mark';
	import IconQuiet from '~icons/material-symbols/sensors-off';
	import IconPerson from '~icons/material-symbols/person-add-outline';
	import { ApiError, buildingApi } from '#lib/api.ts';
	import { live, whomOf } from '#lib/announcements/audiences.ts';
	import { DEMO_AIMED, demoApi, demoInsights } from '#lib/app/demo.ts';
	import { byHealth } from '#lib/app/health.ts';
	import HealthIcon from '#lib/app/HealthIcon.svelte';
	import { Source, watching as asking, type Insights } from '#lib/app/source.svelte.ts';
	import { count, PLATFORM_NAMES, serviceName } from '#lib/app/words.ts';
	import { crowdedItems, DEMO_CLASHES, demoServer } from '#lib/lab/demo.ts';
	import { nameIn } from '#lib/people/crowd.ts';
	import { demoSite } from '#lib/people/demo.ts';
	import type { Site } from '#lib/people/site.svelte.ts';
	import { demoPulls } from '#lib/pulls/demo.ts';
	import { REPOSITORY_URL, stateOf } from '#lib/pulls/github.ts';
	import { watching, type Pulls } from '#lib/pulls/pulls.svelte.ts';
	import StateIcon from '#lib/pulls/StateIcon.svelte';
	import Avatar from '#lib/ui/Avatar.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { when } from '#lib/when.ts';
	import Building from './Building.svelte';
	import { factsOf, wallsOf, type Facts } from './facts.ts';
	import Self from './Home.svelte';
	import {
		newcomers,
		newsOfCrashes,
		newsOfLab,
		newsOfPeople,
		newsOfPulls,
		newsOfServices,
		type News
	} from './news.ts';

	interface Props {
		site: Site;
		pulls: Pulls;
		insights: Insights;
		announced: () => Promise<Announced>;
		api?: typeof buildingApi;
	}

	let { site, pulls, insights, announced, api = buildingApi }: Props = $props();

	const sees = $derived({
		lab: site.may('map', 'view'),
		app: site.may('insights', 'view'),
		announcements: site.may('announcements', 'view'),
		support: site.may('support', 'view'),
		pulls: site.may('pulls', 'view'),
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

	$effect(() => {
		void site.profiles;
		const now = JSON.stringify(site.me.rights);
		if (now !== rights) [facts, people] = [undefined, undefined];
		else if (Date.now() - at < EVERY_MS) return;
		rights = now;
		void load();
	});
	$effect(() => (sees.pulls ? watching(pulls) : undefined));

	const { services, crashes } = $derived(insights);
	const usage = $derived(insights.usage(null));
	const announcement = new Source(() => announced(), 5 * 60_000);
	$effect(() => (sees.app ? asking(services, crashes, usage) : undefined));
	$effect(() => (sees.announcements ? asking(announcement) : undefined));
	const health = $derived(byHealth(services.found ?? []));
	const messages = $derived(announcement.found ? live(announcement.found) : []);

	const open = $derived(pulls.list ?? []);
	const news = $derived([
		...(sees.app ? newsOfServices(services.found ?? []) : []),
		...(sees.app ? newsOfCrashes(crashes.found ?? []) : []),
		...(facts ?? []).flatMap(newsOfLab),
		...(sees.pulls ? newsOfPulls(open, (p) => pulls.runs(p)) : []),
		...(site.may('people', 'edit') ? newsOfPeople(people ?? []) : [])
	]);
	/** Where nobody could look, so something may be wrong there. */
	const unknown = $derived(
		[
			['The services', sees.app && !services.unconnected && services.problem],
			['The crashes', sees.app && !crashes.unconnected && crashes.problem],
			['The pull requests', sees.pulls && !pulls.list && pulls.problem]
		].filter(([, why]) => why)
	);
	/** Nothing is fine before everything answered. */
	const told = $derived(
		!!facts &&
			!!people &&
			(!sees.pulls || !!pulls.list || !!pulls.problem) &&
			(!sees.app || [services, crashes].every((s) => !!s.found || !!s.problem))
	);
	const shownPulls = $derived(
		open.toSorted((a, b) => Number(a.draft) - Number(b.draft)).slice(0, ROWS)
	);
	const fresh = $derived(newcomers(people ?? []));

	const NEWS_ICONS: Record<News['about'], typeof IconGo> = {
		battery: IconBattery,
		doubled: IconDoubled,
		quiet: IconQuiet,
		photo: IconGo,
		wall: IconGo,
		clash: IconClash,
		service: IconService,
		crash: IconCrash,
		pull: IconPull,
		approval: IconApproval,
		person: IconPerson
	};
	const ELSEWHERE = [
		['Firebase', IconFirebase, 'https://console.firebase.google.com/project/mybicocca-d862b'],
		['Cloudflare', IconCloudflare, 'https://dash.cloudflare.com/'],
		['Play Console', IconPlay, 'https://play.google.com/console/'],
		['GitHub', IconGitHub, REPOSITORY_URL]
	] as const;

	const nameOf = (id: string, name: string) => nameIn(site.profiles, id) ?? name;
</script>

{#snippet face(id: string, name: string, picture: string | null | undefined, device = false)}
	<span class="face" {@attach tooltip(() => ({ text: name }))}>
		<Avatar
			{id}
			{name}
			{device}
			picture={picture ? site.account.pictureUrl(picture) : undefined}
			size={30}
		/>
	</span>
{/snippet}

<div class="home">
	<h1 class="sr-only">Home</h1>
	{#if nothing}
		<section class="sheet nothing">
			<h2>You're in, but nothing is open to you yet</h2>
			<p>
				What you can see here depends on your tags, and you have none that opens a page. Ask whoever
				invited you to give you one; this page notices by itself.
			</p>
		</section>
	{:else}
		{#if problem}
			<p class="problem" role="alert">Some of this may be missing or old: {problem}.</p>
		{/if}

		<section class="sheet news" aria-labelledby="news">
			<h2 id="news">Needs attention</h2>
			{#if news.length > 0}
				<ul role="list">
					{#each news as n, i (i)}
						{@const Icon = NEWS_ICONS[n.about]}
						<li>
							<a href="{resolve(n.page)}{n.hash}">
								<Icon aria-hidden="true" />
								<span class="text">
									<b>{n.text}</b>
									<span>{n.detail}</span>
								</span>
								<span class="go"><IconGo aria-hidden="true" /></span>
							</a>
						</li>
					{/each}
				</ul>
			{:else if told && unknown.length === 0}
				<p class="fine"><IconFine aria-hidden="true" /> Nothing right now</p>
			{:else if !told && !problem}
				<p class="fine">Looking…</p>
			{/if}
			{#if unknown.length > 0}
				<ul role="list" class="unknown">
					{#each unknown as [what, why] (what)}
						<li><IconUnknown aria-hidden="true" /> {what} can't be checked: {why}.</li>
					{/each}
				</ul>
			{/if}
		</section>

		<div
			class={[
				'tiles',
				{ wide: sees.lab && (sees.app || sees.announcements || sees.pulls || sees.people) }
			]}
		>
			{#if sees.lab}
				<section class="sheet labs">
					<header>
						<h2><a href={resolve('/lab')}>Labs <IconGo aria-hidden="true" /></a></h2>
						{#if site.present.length > 0}
							<div class="there">
								<span>There now</span>
								<span class="faces">
									{#each site.present.slice(0, FACES) as p (p.id)}
										{@render face(
											p.id,
											nameOf(p.id, p.name),
											site.profiles.get(p.id)?.picture,
											p.kind === 'device'
										)}
									{/each}
								</span>
							</div>
						{:else}
							<span class="muted">Nobody there now</span>
						{/if}
					</header>
					{#each facts ?? [] as f (f.building)}
						<Building facts={f} walls={walls.get(f.building) ?? new Map()} />
						<p class="figures">
							<b>{f.building}</b>
							<span>{count(f.beacons.length, 'beacon')}</span>
							<span>{count(f.floors.length, 'floor')}</span>
							{#if f.recordings}
								<span>{count(f.recordings.length, 'recording')}</span>
								{#if f.recordings.length > 0}
									<span>the last sent {when(f.recordings[0].uploadedAtMs)}</span>
								{/if}
							{/if}
						</p>
					{:else}
						<div class="ghost tall" aria-busy="true" aria-label="Loading the building"></div>
					{/each}
				</section>
			{/if}

			{#if sees.app}
				<section class="sheet app">
					<header>
						<h2><a href={resolve('/(site)/app')}>App <IconGo aria-hidden="true" /></a></h2>
						{#if usage.found}
							<span class="muted figures">
								{count(usage.found.installs.week, 'install')} this week
							</span>
						{/if}
					</header>
					{#if services.found}
						<ul role="list" class="services">
							{#each health as { report, state } (report.service)}
								<li><HealthIcon health={state.health} size={17} />{serviceName(report.service)}</li>
							{:else}
								<li class="muted">No requests in the last month.</li>
							{/each}
						</ul>
					{:else if services.unconnected}
						<p>Its usage data isn't connected yet.</p>
					{:else if services.problem}
						<p>The services can't be shown: {services.problem}.</p>
					{:else}
						<div class="ghost low" aria-busy="true" aria-label="Loading the services"></div>
					{/if}
					{#if crashes.problem && !crashes.unconnected}
						<p>The crashes can't be shown: {crashes.problem}.</p>
					{/if}
					{#each crashes.found ?? [] as { platform, crashFree } (platform)}
						{#if crashFree}
							<p>
								<b class="figures">
									{crashFree.installs.toLocaleString('en-GB', { maximumFractionDigits: 1 })}%
								</b>
								of {PLATFORM_NAMES[platform]} installs had no crash this week
							</p>
						{/if}
					{/each}
				</section>
			{/if}

			{#if sees.announcements && messages.length > 0}
				{@const [first, ...more] = messages}
				<a class="sheet message" href={resolve('/(site)/announcements')}>
					<IconAnnouncement aria-hidden="true" />
					<span class="text">
						<b>{first.announcement!.title}</b>
						<span>
							{first.to === 'everyone'
								? 'Shown to everyone'
								: `Shown only to ${whomOf(first)}`}{more.length
								? `, and ${more.length} more for some phones`
								: ''}
						</span>
					</span>
					<span class="go"><IconGo aria-hidden="true" /></span>
				</a>
			{/if}

			{#if sees.pulls}
				<section class="sheet">
					<header>
						<h2>
							<a href={resolve('/(site)/pulls')}>Pull requests <IconGo aria-hidden="true" /></a>
						</h2>
						{#if pulls.list}<span class="muted figures">{open.length} open</span>{/if}
					</header>
					{#if pulls.problem}<p class="muted">{pulls.problem}.</p>{/if}
					<ul role="list" class="pulls">
						{#each shownPulls as p (p.number)}
							{@const runs = pulls.runs(p)}
							<li>
								<a href="{resolve('/(site)/pulls')}#pull-{p.number}">
									<StateIcon state={runs && stateOf(runs)} size={18} />
									<span class="title">{p.title}</span>
									<span class="muted figures">{p.draft ? 'draft ' : ''}#{p.number}</span>
								</a>
							</li>
						{:else}
							{#if pulls.list}
								<li class="muted">None is open.</li>
							{:else if !pulls.problem}
								<li class="ghost" aria-busy="true" aria-label="Loading the pull requests"></li>
							{/if}
						{/each}
					</ul>
				</section>
			{/if}

			{#if sees.people}
				<section class="sheet">
					<header>
						<h2><a href={resolve('/(site)/people')}>People <IconGo aria-hidden="true" /></a></h2>
						{#if people}<span class="muted figures">{people.length}</span>{/if}
					</header>
					{#if people}
						<div class="faces crowd">
							{#each people as p (p.email)}{@render face(
									p.email,
									p.name ?? p.email,
									p.picture
								)}{/each}
						</div>
						<p class="muted">
							{#if fresh.length > 0}
								{new Intl.ListFormat('en-GB').format(fresh.map((p) => p.name ?? p.email))}
								{fresh.length === 1 ? 'is' : 'are'} new this week.
							{/if}
							<a href={resolve('/(site)/permissions')}>What tags allow</a>
						</p>
					{:else if !problem}
						<div class="ghost" aria-busy="true" aria-label="Loading the people"></div>
					{/if}
				</section>
			{/if}
		</div>

		{#if sees.pulls}
			<nav class="elsewhere" aria-label="Elsewhere">
				{#each ELSEWHERE as [name, Icon, url] (name)}
					<a href={url} target="_blank" rel="external noreferrer"
						><Icon aria-hidden="true" /> {name}</a
					>
				{/each}
			</nav>
		{/if}
	{/if}
</div>

{#snippet preview()}
	{@const { api: busy } = demoServer({ items: crowdedItems(), clashes: DEMO_CLASHES })}
	{@const { api: calm } = demoServer({ clashes: [] })}
	{#each [[demoSite(), busy, demoPulls()], [demoSite( { ...VIEWER_RIGHTS, insights: 'view' } ), calm, demoPulls()], [demoSite( { ...NO_RIGHTS, pulls: 'view' } ), calm, demoPulls( { none: true } )], [demoSite(NO_RIGHTS), calm, demoPulls()]] as const as [who, server, some], i (i)}
		<div style="margin-inline: -24px; padding: 24px; background: var(--bg)">
			<Self
				site={who}
				pulls={some}
				insights={demoInsights(i === 1 ? 'broken' : undefined)}
				announced={demoApi(undefined, { announced: i === 0 ? DEMO_AIMED : undefined }).announced}
				api={() => server}
			/>
		</div>
	{/each}
{/snippet}

<style>
	.home {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 20px;
		inline-size: min(1480px, 100%);
		margin-inline: auto;
	}

	.sheet {
		min-inline-size: 0;
		padding: 18px 20px 20px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	.nothing {
		justify-self: center;
		max-inline-size: 540px;
		margin-block-start: 10vh;
		padding: 28px 32px;
	}

	.nothing p {
		margin-block-start: 8px;
	}

	h2 {
		font: var(--type-title-s);
	}

	h2 a {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		color: var(--text);
		text-decoration: none;
	}

	h2 a > :global(svg),
	.go > :global(svg) {
		inline-size: 18px;
		block-size: 18px;
		color: var(--text-muted);
		transition: translate 180ms cubic-bezier(0.2, 0.7, 0.2, 1);
	}

	h2 a:hover > :global(svg),
	.news a:hover .go > :global(svg) {
		translate: 3px 0;
	}

	p,
	.muted,
	.there {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	p {
		text-wrap: pretty;
	}

	p a {
		color: var(--text);
		text-underline-offset: 3px;
	}

	b {
		color: var(--text);
		font: var(--type-ui-strong);
	}

	.problem {
		color: var(--danger);
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 4px 16px;
		min-block-size: 32px;
	}

	/* Beside its heading, or below it when there is much. */
	.news {
		display: grid;
		grid-template-columns: 150px minmax(0, 1fr);
		gap: 0 20px;
		padding-block: 10px;
	}

	.news h2 {
		padding-block: 12px;
	}

	.news ul {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(380px, 100%), 1fr));
		gap: 0 12px;
	}

	.news li a {
		display: grid;
		grid-template-columns: 20px minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
		min-block-size: 46px;
		padding: 6px 12px;
		border-radius: var(--r-sm);
		color: var(--text-muted);
		text-decoration: none;
	}

	.news li a > :global(svg) {
		inline-size: 20px;
		block-size: 20px;
		color: var(--accent-text);
	}

	.news li a:hover {
		background: var(--surface-hover);
	}

	.text {
		display: grid;
		min-inline-size: 0;
		font: var(--type-meta);
	}

	.text > b,
	.crowd + p {
		overflow-wrap: anywhere;
	}

	.text > span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.news ul,
	.news .fine {
		grid-column: 2;
	}

	.unknown li {
		display: grid;
		grid-template-columns: 20px minmax(0, 1fr);
		align-items: center;
		gap: 12px;
		min-block-size: 46px;
		padding: 6px 12px;
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.unknown :global(svg) {
		inline-size: 20px;
		block-size: 20px;
	}

	.fine {
		display: flex;
		align-items: center;
		gap: 8px;
		min-block-size: 46px;
	}

	.fine > :global(svg) {
		inline-size: 20px;
		block-size: 20px;
		color: var(--success);
	}

	.tiles {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-items: start;
		gap: 20px;
	}

	.labs {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
	}

	.labs p {
		display: flex;
		flex-wrap: wrap;
		gap: 0 18px;
	}

	.there,
	.faces {
		display: flex;
		align-items: center;
	}

	.there {
		gap: 12px;
	}

	.face {
		display: grid;
		border-radius: 50%;
		box-shadow: 0 0 0 2px var(--surface);
	}

	.there .face + .face {
		margin-inline-start: -6px;
	}

	.crowd {
		flex-wrap: wrap;
		gap: 6px;
		margin-block: 12px 14px;
	}

	.app {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 12px;
	}

	.services {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 18px;
	}

	.services li {
		display: flex;
		align-items: center;
		gap: 7px;
		font: var(--type-ui);
	}

	.message {
		display: grid;
		grid-template-columns: 20px minmax(0, 1fr) auto;
		align-items: center;
		gap: 14px;
		padding-block: 14px;
		color: var(--text-muted);
		text-decoration: none;
	}

	.message > :global(svg) {
		inline-size: 20px;
		block-size: 20px;
		color: var(--accent-text);
	}

	.message:hover .go > :global(svg) {
		translate: 3px 0;
	}

	.pulls {
		margin: 8px -10px -8px;
	}

	.pulls li a {
		display: grid;
		grid-template-columns: 18px minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
		min-block-size: 38px;
		padding-inline: 10px;
		border-radius: var(--r-sm);
		color: var(--text);
		font: var(--type-ui);
		text-decoration: none;
	}

	.pulls li a:hover {
		background: var(--surface-hover);
	}

	.pulls li.muted {
		padding: 8px 10px;
	}

	.title {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.elsewhere {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.elsewhere a {
		display: inline-flex;
		align-items: center;
		gap: 9px;
		min-block-size: 40px;
		padding-inline: 14px 16px;
		border-radius: var(--r-sm);
		color: var(--text);
		font: var(--type-ui-strong);
		text-decoration: none;
		transition: background-color 150ms;
	}

	.elsewhere a:hover {
		background: var(--surface);
	}

	.elsewhere a > :global(svg) {
		inline-size: 20px;
		block-size: 20px;
		color: var(--text-muted);
	}

	.ghost {
		block-size: 120px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
		animation: wait 1.2s ease-in-out infinite alternate;
	}

	.ghost.low {
		block-size: 52px;
	}

	.ghost.tall {
		block-size: auto;
		aspect-ratio: 2;
	}

	@keyframes wait {
		to {
			opacity: 0.55;
		}
	}

	@media (min-width: 1040px) {
		.tiles.wide {
			grid-template-columns: minmax(0, 1.9fr) minmax(320px, 1fr);
		}

		.tiles.wide > .labs {
			grid-row: 1 / span 5;
		}
	}

	@media (max-width: 760px) {
		.news {
			grid-template-columns: minmax(0, 1fr);
		}

		.news ul,
		.news .fine {
			grid-column: 1;
		}

		.sheet {
			padding-inline: 14px;
		}

		.news ul {
			margin-inline: -8px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.ghost {
			animation: none;
		}

		h2 a > :global(svg),
		.go > :global(svg) {
			transition: none;
		}
	}
</style>
