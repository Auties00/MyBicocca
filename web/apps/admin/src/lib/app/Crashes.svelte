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
	import ShapeBadge from '#lib/ui/ShapeBadge.svelte';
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
	{@const fresh = i.signals.some((s) => s === 'new' || s === 'back')}
	<li>
		<a class="row" href={i.url ?? CONSOLE} target="_blank" rel="external noreferrer">
			<span
				class={['icon', i.type, { fresh }]}
				{@attach tooltip(() => ({ text: CRASH_NAMES[i.type] }))}
			>
				<ShapeBadge shape={fresh ? 'softBurst' : 'cookie4'} icon={ICONS[i.type]} />
				<span class="sr-only">{CRASH_NAMES[i.type]}</span>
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
					<ul role="list" class="m-rows">
						{#each broke as i (i.id)}{@render issue(i)}{/each}
					</ul>
				{:else}
					<p class="none">Nothing crashed or froze in the last seven days.</p>
				{/if}
				{#if survived.length > 0}
					<div class="survived">
						<Disclosure title="Errors the app survived ({survived.length})">
							<ul role="list" class="m-rows">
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
					<ul role="list" class="m-rows">
						{#each errors as error, i (i)}
							<li>
								<div class="row">
									<span class="icon crash">
										<ShapeBadge shape="cookie4" icon={IconCrash} />
										<span class="sr-only">Uncaught error</span>
									</span>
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
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 2px 20px;
		padding: 8px 4px 0;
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
		padding: 20px;
		border-radius: var(--r-lg);
		background: var(--surface);
	}

	.row {
		display: grid;
		grid-template-columns: 40px minmax(0, 1fr) auto 18px;
		align-items: center;
		gap: 16px;
		padding: 12px 18px 12px 16px;
		border-radius: inherit;
		color: var(--text-muted);
		text-decoration: none;
	}

	a.row {
		transition: background-color var(--effects-fast);
	}

	a.row:hover {
		background: color-mix(in srgb, var(--surface), var(--surface-hover) 55%);
	}

	.row > :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	.icon {
		--shape: var(--surface-hover);
		--ink: var(--danger);
		display: grid;
	}

	.icon.freeze {
		--ink: var(--ibeacon);
	}

	.icon.error {
		--ink: var(--text-muted);
	}

	.icon.fresh {
		--shape: #8a3415;
		--ink: #ffe3d8;
	}

	.icon.freeze.fresh {
		--shape: #1a4a79;
		--ink: #dcecff;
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
		padding-inline: 4px;
	}

	.survived ul {
		margin: 6px -4px 0;
	}

	@media (max-width: 560px) {
		.row {
			grid-template-columns: 40px minmax(0, 1fr);
			gap: 12px 14px;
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
