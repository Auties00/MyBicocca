<script lang="ts" module>
	export { preview };

	const MOST_SERVICES = 12;
	const MOST_BROKEN = 3;
	const MOST_ACTIONS = 8;
	/** With the announcements below them. */
	const FEWER_ACTIONS = 5;
	const MOST_BARS = 3;
	const MOST_MESSAGES = 2;
</script>

<script lang="ts">
	import IconFreeze from '~icons/material-symbols/ac-unit';
	import IconCrash from '~icons/material-symbols/bolt-outline';
	import IconShown from '~icons/material-symbols/campaign';
	import IconPhone from '~icons/material-symbols/smartphone-outline';
	import { live, shownTo } from '#lib/announcements/audiences.ts';
	import Again from '#lib/ui/Again.svelte';
	import Card from '#lib/ui/Card.svelte';
	import PageHead from '#lib/ui/PageHead.svelte';
	import { clockTime, fullDate, when } from '#lib/when.ts';
	import Self from './App.svelte';
	import Bars from './Bars.svelte';
	import { DEMO_AIMED, demoInsights } from './demo.ts';
	import Found from './Found.svelte';
	import { byHealth, everyHour, usedPerDay } from './health.ts';
	import HealthIcon from './HealthIcon.svelte';
	import { crashLook, overall } from './overall.ts';
	import { byConcern, pressing } from './overview.ts';
	import { watching, type Insights } from './source.svelte.ts';
	import Strip from './Strip.svelte';
	import Trend from './Trend.svelte';
	import {
		count,
		CRASH_NAMES,
		fineShare,
		journeyName,
		percent,
		PLATFORM_NAMES,
		screenName,
		serviceName,
		shareColor,
		SIGNAL_TEXTS
	} from './words.ts';
	import Worked from './Worked.svelte';

	interface Props {
		insights: Insights;
		/** What of it this person may see. */
		sees: { insights: boolean; announcements: boolean };
	}

	/** The worst and the latest of everything; each tile opens all of it. */
	let { insights, sees }: Props = $props();

	const { services, crashes, webErrors, announced } = $derived(insights);
	const usage = $derived(insights.usage(null));
	const all = $derived([
		...(sees.insights ? [services, crashes, webErrors, usage] : []),
		...(sees.announcements ? [announced] : [])
	]);
	const atMs = $derived(all[0]?.atMs ?? 0);
	const looking = $derived(all.some((s) => s.looking));

	const health = $derived(byHealth(services.found ?? []));
	const mood = $derived(services.found ? overall(services.found).mood : 'quiet');
	const ill = $derived(health.filter((h) => h.state.sinceMs !== null).length);
	const broken = $derived(pressing(crashes.found ?? [], webErrors.found ?? []));
	const messages = $derived(announced.found ? live(announced.found) : []);

	const DAY_MS = 86_400_000;
	const since = (ms: number) => (Date.now() - ms < DAY_MS ? clockTime(ms) : fullDate(ms));

	$effect(() => watching(...all));
</script>

<div class="page">
	<PageHead
		look="app"
		icon={IconPhone}
		shape="clover4"
		title="App"
		about={sees.insights
			? 'How MyBicocca does out there, as the apps themselves tell.'
			: 'What MyBicocca tells everyone who uses it.'}
	>
		{#snippet aside()}
			<Again {atMs} {looking} onclick={() => all.forEach((s) => void s.look(true))} />
		{/snippet}
	</PageHead>

	<!-- Services, usage and the web app's errors all need the same key: told once. -->
	{#if sees.insights && services.unconnected}
		<Found source={services} from="usage" />
	{/if}

	<div
		class={['tiles', { few: services.unconnected, unused: !usage.found, alone: !sees.insights }]}
	>
		{#if sees.insights && !services.unconnected}
			<div class="services">
				<Card
					look={mood}
					title="University services"
					note={!services.found || health.length === 0
						? undefined
						: ill > 0
							? `${ill} of ${health.length} in trouble`
							: 'No trouble'}
					page="/(site)/app/services"
				>
					<Found source={services} from="usage">
						{#if health.length > 0}
							<ul role="list" class="answers">
								{#each health.slice(0, MOST_SERVICES) as { report, state, day } (report.service)}
									{@const name = serviceName(report.service)}
									<li>
										<HealthIcon health={state.health} size={20} />
										<span class="name">
											<b>{name}</b>
											{#if state.sinceMs}
												<span class={state.health}>since {since(state.sinceMs)}</span>
											{/if}
										</span>
										<Strip
											tallies={everyHour(report.hours, 24)}
											nameOf={() => ''}
											label="{name}, failed requests by hour in the last day"
										/>
										<span class="share figures">{percent(day.failed, day.all)}</span>
									</li>
								{/each}
							</ul>
							<p class="key">
								{#if health.length > MOST_SERVICES}
									And {health.length - MOST_SERVICES} more.
								{/if}
								Requests that failed in the last 24 hours, hour by hour.
							</p>
						{:else}
							<p>No app has sent a request in the last 30 days.</p>
						{/if}
					</Found>
				</Card>
			</div>
		{/if}

		{#if sees.insights}
			<div class="crashes">
				<Card
					look={crashLook(crashes.found)}
					title="Crashes"
					note="last 7 days"
					page="/(site)/app/crashes"
				>
					<Found source={crashes} from="firebase">
						{#each crashes.found ?? [] as { platform, crashFree } (platform)}
							{#if crashFree}
								<p class="hero">
									<b class="figures" style:color={shareColor(crashFree.installs)}>
										{fineShare(crashFree.installs)}
									</b>
									of {PLATFORM_NAMES[platform]} installs had no crash
								</p>
							{/if}
						{/each}
					</Found>
					{#if broken.length > 0}
						<ul role="list" class="broken">
							{#each broken.slice(0, MOST_BROKEN) as b (b.id)}
								{@const Icon = b.type === 'freeze' ? IconFreeze : IconCrash}
								<li>
									<span class={['icon', b.type]}><Icon aria-label={CRASH_NAMES[b.type]} /></span>
									<span class="what">
										<b>{b.title}</b>
										<span>
											{#if b.signal}<i>{SIGNAL_TEXTS[b.signal][0]}</i>{/if}
											{b.where}{#if b.lastSeenAtMs}, last {when(b.lastSeenAtMs)}{/if}
										</span>
									</span>
									<span class="share figures">{count(b.times, 'time')}</span>
								</li>
							{/each}
						</ul>
						{#if broken.length > MOST_BROKEN}
							<p class="key">And {broken.length - MOST_BROKEN} more.</p>
						{/if}
					{:else if crashes.found && (webErrors.found || webErrors.unconnected)}
						<p>Nothing crashed or froze.</p>
					{/if}
				</Card>
			</div>
		{/if}

		{#if sees.announcements}
			<div class="messages">
				<Card
					look={messages.length > 0 ? 'message' : 'silent'}
					title="Announcements"
					page="/(site)/app/announcements"
				>
					{#if sees.insights && announced.unconnected}
						<p>Not connected yet: this needs the same key as the crashes.</p>
					{:else}
						<Found source={announced} from="firebase">
							{#if messages.length > 0}
								<ul role="list" class="broken">
									{#each messages.slice(0, MOST_MESSAGES) as one, i (i)}
										<li>
											<span class="icon shown"><IconShown aria-hidden="true" /></span>
											<span class="what">
												<b>{one.announcement!.title}</b>
												<span>{shownTo(one)}</span>
											</span>
										</li>
									{/each}
								</ul>
								{#if messages.length > MOST_MESSAGES}
									<p class="key">And {messages.length - MOST_MESSAGES} more.</p>
								{/if}
							{:else}
								<p>Nothing is shown now.</p>
							{/if}
						</Found>
					{/if}
				</Card>
			</div>
		{/if}

		{#if sees.insights && usage.found}
			{@const { days, installs, versions, journeys, screens } = usage.found}
			{@const perDay = usedPerDay(days)}
			<div class="installs">
				<Card look="app" title="Installs" note="that were used" page="/(site)/app/installs">
					<dl class="figures">
						<div class="first">
							<dt>last 7 days</dt>
							<dd>{installs.week.toLocaleString('en-GB')}</dd>
						</div>
						<div>
							<dt>last 24 hours</dt>
							<dd>{installs.day.toLocaleString('en-GB')}</dd>
						</div>
						<div>
							<dt>last 30 days</dt>
							<dd>{installs.month.toLocaleString('en-GB')}</dd>
						</div>
					</dl>
					<div class="trend">
						<Trend
							values={perDay}
							label="Installs used per day in the last month"
							ends={[count(perDay.length, 'day') + ' ago', 'yesterday']}
						/>
					</div>
				</Card>
			</div>
			<div class="actions">
				<Card
					look="actions"
					title="What people do"
					note="and how often it worked"
					page="/(site)/app/actions"
				>
					{#if journeys.length > 0}
						<ul role="list" class="journeys">
							{#each byConcern(journeys).slice(0, sees.announcements ? FEWER_ACTIONS : MOST_ACTIONS) as j (j.name)}
								<li><span>{journeyName(j.name)}</span><Worked journey={j} /></li>
							{/each}
						</ul>
					{:else}
						<p>Nobody did anything in the last 7 days.</p>
					{/if}
				</Card>
			</div>
			<div class="versions">
				<Card look="labs" title="Versions" page="/(site)/app/installs" part="versions">
					{#if versions.length > 0}
						<Bars
							rows={versions.slice(0, MOST_BARS).map((v) => ({
								name: v.app,
								note: PLATFORM_NAMES[v.platform],
								value: v.installs
							}))}
						/>
					{:else}
						<p>None in the last 7 days.</p>
					{/if}
				</Card>
			</div>
			<div class="screens">
				<Card look="people" title="Screens" page="/(site)/app/actions" part="screens">
					{#if screens.length > 0}
						<Bars
							rows={screens
								.slice(0, MOST_BARS)
								.map((s) => ({ name: screenName(s.screen), value: s.opened }))}
						/>
					{:else}
						<p>None in the last 7 days.</p>
					{/if}
				</Card>
			</div>
		{:else if sees.insights && !usage.unconnected}
			<div class="usage">
				<Card look="app" title="Installs" page="/(site)/app/installs">
					<Found source={usage} from="usage" />
				</Card>
			</div>
		{/if}
	</div>
	{#if usage.found && usage.problem}
		<p class="old" role="alert">The usage may be out of date: {usage.problem}.</p>
	{/if}
</div>

{#snippet preview()}
	{@const both = { insights: true, announcements: true }}
	{#each [[demoInsights( undefined, { announced: DEMO_AIMED } ), both], [demoInsights('calm'), both], [demoInsights('empty'), both], [demoInsights('closed'), both], [demoInsights('broken'), both], [demoInsights( undefined, { crashFree: 93.4 } ), { ...both, announcements: false }], [demoInsights(), { ...both, insights: false }]] as const as [some, mine], i (i)}
		<div style="margin-inline: -24px; padding: 24px; background: var(--bg)">
			<Self insights={some} sees={mine} />
		</div>
	{/each}
{/snippet}

<style>
	.page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
		inline-size: min(1480px, 100%);
		margin-inline: auto;
	}

	p {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.old {
		color: var(--danger);
	}

	.tiles {
		display: grid;
		grid-template:
			'services services crashes crashes' auto
			'installs actions actions versions' auto
			'installs messages messages screens' auto
			/ minmax(0, 5fr) minmax(0, 2fr) minmax(0, 2fr) minmax(0, 3fr);
		gap: 16px;
	}

	.tiles.unused {
		grid-template:
			'services services crashes crashes' auto
			'installs installs installs messages' auto
			/ minmax(0, 5fr) minmax(0, 2fr) minmax(0, 2fr) minmax(0, 3fr);
	}

	.tiles.few {
		grid-template: none;
		grid-auto-columns: minmax(0, 1fr);
		grid-auto-flow: column;
	}

	.tiles.alone {
		grid-template: 'messages' auto / minmax(0, 560px);
	}

	.tiles > div {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}

	.services {
		grid-area: services;
	}

	.crashes {
		grid-area: crashes;
	}

	.installs {
		grid-area: installs;
	}

	.actions {
		grid-area: actions;
	}

	.versions {
		grid-area: versions;
	}

	.screens {
		grid-area: screens;
	}

	.messages {
		grid-area: messages;
	}

	.usage {
		grid-area: installs;
	}

	/* Whoever can't see the announcements sees more of the rest. */
	.tiles:not(:has(> .messages)) > .usage {
		grid-column-end: -1;
	}

	.few > div {
		grid-area: auto;
	}

	b {
		color: var(--text);
		font: var(--type-ui-strong);
	}

	.key {
		margin-block-start: auto;
		font: var(--type-meta);
	}

	.share {
		color: var(--text);
		font: var(--type-ui-strong);
		text-align: end;
		white-space: nowrap;
	}

	.answers {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(340px, 100%), 1fr));
		gap: 14px 32px;
	}

	.answers > li {
		--strip: 24px;
		display: grid;
		grid-template-columns: 20px minmax(0, 1fr) minmax(60px, 116px) 44px;
		align-items: center;
		gap: 12px;
	}

	.name {
		display: flex;
		flex-wrap: wrap;
		gap: 0 10px;
	}

	.name > span {
		font: var(--type-ui);
	}

	.name > .down {
		color: var(--danger);
	}

	.name > .troubled {
		color: var(--warning);
	}

	.hero > b {
		margin-inline-end: 4px;
		font: 700 2.25rem / 1.1112 var(--font-ui);
		letter-spacing: -0.02em;
	}

	.broken {
		display: grid;
		gap: 12px;
	}

	.broken > li {
		display: grid;
		grid-template-columns: 22px minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
	}

	.icon {
		display: grid;
		color: var(--danger-solid);
	}

	.icon.freeze {
		color: var(--ibeacon);
	}

	.icon.shown {
		color: var(--accent-text);
	}

	.icon > :global(svg) {
		inline-size: 22px;
		block-size: 22px;
	}

	.what {
		display: grid;
		gap: 2px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.what > b {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.what i {
		margin-inline-end: 6px;
		padding: 1px 7px;
		border-radius: 7px;
		background: var(--warning-container);
		color: var(--on-warning-container);
		font-style: normal;
	}

	dl {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 8px 32px;
	}

	dl > div {
		display: flex;
		flex-direction: column-reverse;
	}

	dt {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	dd {
		color: var(--text);
		font: var(--type-title-s);
	}

	.first > dd {
		font: 700 2.25rem / 1.1112 var(--font-ui);
		letter-spacing: -0.02em;
	}

	.trend {
		display: grid;
		flex: 1;
		min-block-size: 120px;
	}

	.journeys {
		--change-order: -1;
		display: grid;
		gap: 12px;
	}

	.journeys > li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 2px 16px;
		color: var(--text);
		font: var(--type-ui-strong);
	}

	@media (min-width: 1161px) {
		.tiles:not(:has(> .messages)) > .actions {
			grid-row-end: messages;
		}
	}

	@media (max-width: 1160px) {
		.tiles:not(.few, .alone) {
			grid-template:
				'services services' auto
				'crashes messages' auto
				'installs actions' auto
				'versions screens' auto
				/ minmax(0, 1fr) minmax(0, 1fr);
		}

		.tiles:not(:has(> .messages)) > .crashes,
		.usage {
			grid-column-end: -1;
		}
	}

	@media (max-width: 760px) {
		.tiles:not(.few, .alone) {
			grid-template:
				'services' auto
				'crashes' auto
				'messages' auto
				'installs' auto
				'actions' auto
				'versions' auto
				'screens' auto
				/ minmax(0, 1fr);
		}

		.tiles.few {
			grid-auto-flow: row;
		}
	}
</style>
