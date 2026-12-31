<script lang="ts" module>
	export { preview };

	const MOST_SERVICES = 10;
	const MOST_BROKEN = 3;
	const MOST_ACTIONS = 5;
	const MOST_BARS = 3;
</script>

<script lang="ts">
	import IconFreeze from '~icons/material-symbols/ac-unit';
	import IconCrash from '~icons/material-symbols/bolt-outline';
	import IconAgain from '~icons/material-symbols/refresh';
	import Button from '#lib/ui/Button.svelte';
	import { clockTime, fullDate, when } from '#lib/when.ts';
	import Self from './App.svelte';
	import Bars from './Bars.svelte';
	import { demoInsights } from './demo.ts';
	import Found from './Found.svelte';
	import { byHealth, everyHour } from './health.ts';
	import HealthIcon from './HealthIcon.svelte';
	import { byConcern, pressing } from './overview.ts';
	import { watching, type Insights } from './source.svelte.ts';
	import Strip from './Strip.svelte';
	import Tile from './Tile.svelte';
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
		SIGNAL_TEXTS
	} from './words.ts';
	import Worked from './Worked.svelte';

	/** The worst and the latest of everything; each tile opens all of it. */
	let { insights }: { insights: Insights } = $props();

	const { services, crashes, webErrors } = $derived(insights);
	const usage = $derived(insights.usage(null));
	const all = $derived([services, crashes, webErrors, usage]);
	const looking = $derived(all.some((s) => s.looking));

	const health = $derived(byHealth(services.found ?? []));
	const ill = $derived(health.filter((h) => h.state.sinceMs !== null).length);
	const broken = $derived(pressing(crashes.found ?? [], webErrors.found ?? []));

	const DAY_MS = 86_400_000;
	const since = (ms: number) => (Date.now() - ms < DAY_MS ? clockTime(ms) : fullDate(ms));

	$effect(() => watching(...all));
</script>

<div class="page">
	<header>
		<div>
			<h1>App</h1>
			<p>How MyBicocca does out there, as the apps themselves tell.</p>
		</div>
		<div class="again">
			{#if services.atMs > 0}<span class="figures">Checked {when(services.atMs)}</span>{/if}
			<Button
				icon={IconAgain}
				label="Check again"
				disabled={looking}
				onclick={() => all.forEach((s) => void s.look(true))}
			/>
		</div>
	</header>

	<!-- Services, usage and the web app's errors all need the same key: told once. -->
	{#if services.unconnected}
		<Found source={services} from="usage" />
	{/if}

	<div class={['tiles', { few: services.unconnected }]}>
		{#if !services.unconnected}
			<div class="services">
				<Tile
					title="University services"
					note={!services.found || health.length === 0
						? undefined
						: ill > 0
							? `${ill} of ${health.length} in trouble`
							: 'No trouble'}
					page="services"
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
									And {health.length - MOST_SERVICES} more that work.
								{/if}
								Requests that failed in the last 24 hours, hour by hour.
							</p>
						{:else}
							<p>No app has sent a request in the last 30 days.</p>
						{/if}
					</Found>
				</Tile>
			</div>
		{/if}

		<div class="crashes">
			<Tile title="Crashes" note="last 7 days" page="crashes">
				<Found source={crashes} from="firebase">
					{#each crashes.found ?? [] as { platform, crashFree } (platform)}
						{#if crashFree}
							<p class="hero">
								<b class="figures">{fineShare(crashFree.installs)}</b>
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
			</Tile>
		</div>

		{#if usage.found}
			{@const { days, installs, versions, journeys, screens } = usage.found}
			<!-- Today has only begun, and would always look like a fall. -->
			{@const perDay = days.slice(0, -1).map((d) => d.android + d.ios + d.web)}
			<div class="installs">
				<Tile title="Installs" note="that were used" page="installs">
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
				</Tile>
			</div>
			<div class="actions">
				<Tile title="What people do" note="and how often it worked" page="actions">
					{#if journeys.length > 0}
						<ul role="list" class="journeys">
							{#each byConcern(journeys).slice(0, MOST_ACTIONS) as j (j.name)}
								<li><span>{journeyName(j.name)}</span><Worked journey={j} /></li>
							{/each}
						</ul>
					{:else}
						<p>Nobody did anything in the last 7 days.</p>
					{/if}
				</Tile>
			</div>
			<div class="versions">
				<Tile title="Versions" page="installs" part="versions">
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
				</Tile>
			</div>
			<div class="screens">
				<Tile title="Screens" page="actions" part="screens">
					{#if screens.length > 0}
						<Bars
							rows={screens
								.slice(0, MOST_BARS)
								.map((s) => ({ name: screenName(s.screen), value: s.opened }))}
						/>
					{:else}
						<p>None in the last 7 days.</p>
					{/if}
				</Tile>
			</div>
		{:else if !usage.unconnected}
			<div class="usage">
				<Tile title="Installs" page="installs"><Found source={usage} from="usage" /></Tile>
			</div>
		{/if}
	</div>
	{#if usage.found && usage.problem}
		<p class="old" role="alert">The usage may be out of date: {usage.problem}.</p>
	{/if}
</div>

{#snippet preview()}
	{#each [undefined, 'calm', 'empty', 'closed', 'broken'] as const as how (how)}
		<div style="margin-inline: -24px; padding: 24px; background: var(--bg)">
			<Self insights={demoInsights(how)} />
		</div>
	{/each}
{/snippet}

<style>
	.page {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 20px;
		inline-size: min(1480px, 100%);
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

	p,
	.again {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.again {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.old {
		color: var(--danger);
	}

	.tiles {
		--ghost: var(--surface-sunken);
		display: grid;
		grid-template:
			'services services crashes crashes' auto
			'installs actions actions versions' auto
			'installs actions actions screens' auto
			/ minmax(0, 5fr) minmax(0, 2fr) minmax(0, 2fr) minmax(0, 3fr);
		gap: 14px;
	}

	.tiles.few {
		grid-template: 'crashes' auto / minmax(0, 1fr);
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

	.usage {
		grid-area: installs / installs / screens / screens;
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
		font: var(--type-title-l);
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
		font: var(--type-title-s);
	}

	.first > dd {
		font: var(--type-title-l);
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
		font: var(--type-ui-strong);
	}

	@media (max-width: 1160px) {
		.tiles {
			grid-template:
				'services services' auto 'crashes crashes' auto 'installs actions' auto 'versions screens' auto / minmax(
					0,
					1fr
				)
				minmax(0, 1fr);
		}
	}

	@media (max-width: 760px) {
		.tiles {
			grid-template: 'services' auto 'crashes' auto 'installs' auto 'actions' auto 'versions' auto 'screens' auto / minmax(
					0,
					1fr
				);
		}
	}
</style>
