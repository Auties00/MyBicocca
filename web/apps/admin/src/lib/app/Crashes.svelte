<script lang="ts" module>
	export { preview };

	const CONSOLE = 'https://console.firebase.google.com/project/mybicocca-d862b/crashlytics';
</script>

<script lang="ts">
	import type { CrashIssue, WebError } from '@mybicocca/lab-server/protocol';
	import IconOut from '~icons/material-symbols/open-in-new';
	import IconError from '~icons/material-symbols/healing-outline';
	import IconCrash from '~icons/material-symbols/bolt-outline';
	import IconFreeze from '~icons/material-symbols/ac-unit';
	import Disclosure from '#lib/ui/Disclosure.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { when } from '#lib/when.ts';
	import Self from './Crashes.svelte';
	import { demoInsights } from './demo.ts';
	import Found from './Found.svelte';
	import type { Insights } from './source.svelte.ts';
	import {
		count,
		CRASH_NAMES,
		fineShare,
		PLATFORM_NAMES,
		shareColor,
		SIGNAL_TEXTS
	} from './words.ts';

	interface Props {
		crashes: Insights['crashes'];
		webErrors: Insights['webErrors'];
	}

	/** What broke in the last seven days. */
	let { crashes, webErrors }: Props = $props();

	const ICONS = { crash: IconCrash, freeze: IconFreeze, error: IconError };
	/** "1.0.2 to 1.1.0", without the build numbers that Firebase adds. */
	function versions({ firstVersion, lastVersion }: CrashIssue): string {
		const [first, last] = [firstVersion, lastVersion].map((v) => v.replace(/ \(.*\)$/, ''));
		return first === last || !first ? last : `${first} to ${last}`;
	}
	const place = (error: WebError) => error.stack.split('\n')[0];
</script>

{#snippet toFirebase()}
	<a href={CONSOLE} target="_blank" rel="external noreferrer">Open Firebase</a>
{/snippet}

{#snippet issue(i: CrashIssue)}
	{@const Icon = ICONS[i.type]}
	<li>
		<a class="row" href={i.url ?? CONSOLE} target="_blank" rel="external noreferrer">
			<span class={['icon', i.type]} {@attach tooltip(() => ({ text: CRASH_NAMES[i.type] }))}>
				<Icon aria-label={CRASH_NAMES[i.type]} />
			</span>
			<span class="text">
				<b>{i.title}</b>
				<span>{i.subtitle}</span>
				<span class="about">
					<span>{versions(i)}</span>
					{#if i.lastSeenAtMs}<span>last {when(i.lastSeenAtMs)}</span>{/if}
					{#each i.signals as signal (signal)}
						<span
							class={['signal', signal]}
							{@attach tooltip(() => ({ text: SIGNAL_TEXTS[signal][1] }))}
						>
							{SIGNAL_TEXTS[signal][0]}
						</span>
					{/each}
				</span>
			</span>
			<span class="many figures">
				<b>{count(i.events, 'time')}</b>
				<span>on {count(i.installs, 'install')}</span>
			</span>
			<IconOut aria-hidden="true" />
		</a>
	</li>
{/snippet}

{#snippet share(n: number)}
	<b class="figures" style:color={shareColor(n)}>{fineShare(n)}</b>
{/snippet}

<Found source={crashes} from="firebase" instead={toFirebase}>
	{#snippet children(apps)}
		{#each apps as { platform, crashFree, issues } (platform)}
			{@const [broke, survived] = [
				issues.filter((i) => i.type !== 'error'),
				issues.filter((i) => i.type === 'error')
			]}
			<div class="sheet">
				<header>
					<h2>{PLATFORM_NAMES[platform]}</h2>
					{#if crashFree}
						<p>
							{@render share(crashFree.installs)} of installs and
							{@render share(crashFree.sessions)} of sessions had no crash
						</p>
					{/if}
				</header>
				{#if broke.length > 0}
					<ul role="list">
						{#each broke as i (i.id)}{@render issue(i)}{/each}
					</ul>
				{:else}
					<p class="none">Nothing crashed or froze in the last seven days.</p>
				{/if}
				{#if survived.length > 0}
					<div class="survived">
						<Disclosure title="Errors the app survived ({survived.length})">
							<ul role="list">
								{#each survived as i (i.id)}{@render issue(i)}{/each}
							</ul>
						</Disclosure>
					</div>
				{/if}
			</div>
		{/each}
	{/snippet}
</Found>

{#if !webErrors.unconnected}
	<Found source={webErrors} from="usage">
		{#snippet children(errors)}
			<div class="sheet">
				<header><h2>{PLATFORM_NAMES.web}</h2></header>
				{#if errors.length > 0}
					<ul role="list">
						{#each errors as error, i (i)}
							<li>
								<div class="row">
									<span class="icon crash"><IconCrash aria-label="Uncaught error" /></span>
									<span class="text">
										<b>{error.name}</b>
										<span class="place" {@attach tooltip(() => ({ text: error.stack }))}>
											{place(error)}
										</span>
										<span class="about"><span>last {when(error.lastSeenAtMs)}</span></span>
									</span>
									<span class="many figures">
										<b>{count(error.times, 'time')}</b>
										<span>on {count(error.installs, 'install')}</span>
									</span>
								</div>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="none">Nothing broke in the last seven days.</p>
				{/if}
			</div>
		{/snippet}
	</Found>
{/if}

{#snippet preview()}
	{#each [demoInsights(), demoInsights('closed'), demoInsights('empty'), demoInsights( undefined, { crashFree: 93.4 } )] as demo, i (i)}
		<div
			style="display: grid; gap: 14px"
			{@attach () => [demo.crashes, demo.webErrors].forEach((s) => void s.look())}
		>
			<Self crashes={demo.crashes} webErrors={demo.webErrors} />
		</div>
	{/each}
{/snippet}

<style>
	.sheet {
		padding: 6px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 2px 20px;
		padding: 10px 14px 8px;
	}

	h2 {
		font: var(--type-title-s);
	}

	p,
	.text,
	.many {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	b {
		color: var(--text);
		font: var(--type-ui-strong);
	}

	.none {
		padding: 10px 14px 14px;
	}

	li {
		border-block-start: 1px solid var(--border);
	}

	.row {
		display: grid;
		grid-template-columns: 22px minmax(0, 1fr) auto 16px;
		align-items: center;
		gap: 14px;
		padding: 11px 14px;
		color: var(--text-muted);
		text-decoration: none;
	}

	a.row:hover {
		border-radius: var(--r-sm);
		background: var(--surface-hover);
	}

	.row > :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	.icon {
		display: grid;
		color: var(--text-muted);
	}

	.icon > :global(svg) {
		inline-size: 22px;
		block-size: 22px;
	}

	.icon.crash {
		color: var(--danger-solid);
	}

	.icon.freeze {
		color: var(--ibeacon);
	}

	.text {
		display: grid;
		min-inline-size: 0;
	}

	.text > b,
	.text > span {
		overflow-wrap: anywhere;
	}

	.place {
		overflow: hidden;
		font: 0.8125rem / 1.6 var(--font-mono);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.about {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px 14px;
		font: var(--type-meta);
	}

	.signal {
		padding: 1px 8px;
		border-radius: 7px;
		background: var(--surface-sunken);
		color: var(--text);
	}

	.signal.new,
	.signal.back {
		background: var(--warning-container);
		color: var(--on-warning-container);
	}

	.many {
		display: grid;
		justify-items: end;
		white-space: nowrap;
	}

	.many > span {
		font: var(--type-meta);
	}

	.survived {
		padding: 6px 14px;
		border-block-start: 1px solid var(--border);
	}

	.survived ul {
		margin-inline: -14px;
	}

	@media (max-width: 560px) {
		.row {
			grid-template-columns: 22px minmax(0, 1fr);
		}

		.many {
			display: flex;
			grid-column: 2;
			gap: 6px;
			margin-block-start: -10px;
			align-items: baseline;
		}

		.row > :global(svg) {
			display: none;
		}
	}
</style>
