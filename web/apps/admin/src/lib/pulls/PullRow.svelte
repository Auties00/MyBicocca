<script lang="ts">
	import type { PullPage } from '@mybicocca/lab-server/protocol';
	import { page } from '$app/state';
	import IconAndroid from '~icons/material-symbols/android';
	import IconOut from '~icons/material-symbols/open-in-new';
	import IconLanding from '~icons/material-symbols/web';
	import IconOpen from '~icons/material-symbols/keyboard-arrow-down';
	import IconWeb from '~icons/material-symbols/language';
	import Fold from '#lib/ui/Fold.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import Wave from '#lib/ui/Wave.svelte';
	import { fullDate, when } from '#lib/when.ts';
	import Checks from './Checks.svelte';
	import { stateOf, type Pull, type Run } from './github.ts';
	import StateBadge from './StateBadge.svelte';
	import { below, inWords } from './words.ts';

	interface Props {
		pull: Pull;
		/** All that are open, to tell what it builds on. */
		all: readonly Pull[];
		runs: readonly Run[] | undefined;
		found: PullPage | undefined;
		open?: boolean;
	}

	let { pull, all, runs, found, open = $bindable(false) }: Props = $props();

	const id = $props.id();
	const base = $derived(below(pull, all));
	const state = $derived(runs && stateOf(runs));
	const missing = $derived(found ? found.missing.android.length + found.missing.web.length : 0);

	const LINKS = {
		web: ['Web app', IconWeb],
		'web-demo': ['Web demo', IconWeb],
		android: ['Android', IconAndroid],
		'android-demo': ['Android demo', IconAndroid],
		landing: ['Landing page', IconLanding]
	} as const;
</script>

<li id="pull-{pull.number}" class={{ aimed: page.url.hash === `#pull-${pull.number}` }}>
	<div class="state"><StateBadge {state} /></div>
	<div class="main">
		<h3>
			<a href={pull.url} target="_blank" rel="external noreferrer">
				{pull.title} <span class="number figures">#{pull.number}</span>
			</a>
		</h3>
		<p class="about">
			<span>{pull.author}</span>
			{#if base}
				<span>on top of <a href="#pull-{base.number}">#{base.number}</a></span>
			{:else if pull.base !== 'main'}
				<span>into {pull.base}</span>
			{/if}
			<span {@attach tooltip(() => ({ text: fullDate(pull.updatedAtMs) }))}>
				changed {when(pull.updatedAtMs)}
			</span>
		</p>
		<p class={['checks', state]}>
			{runs ? inWords(runs) : 'Asking GitHub about its checks…'}{#if missing > 0}. {missing}
				{missing === 1 ? 'screenshot is' : 'screenshots are'} missing{/if}
		</p>
		{#if runs?.some((r) => r.state === 'running')}
			{@const done = runs.filter((r) => r.state !== 'running').length}
			<div class="wave">
				<Wave {done} all={runs.length} label="Checks that are done" />
				<span class="figures">{done} of {runs.length} done</span>
			</div>
		{/if}
	</div>
	<div class="more">
		{#if found?.page}
			<a class="page" href={found.page} target="_blank" rel="external noreferrer">
				Checks page <IconOut aria-hidden="true" />
			</a>
		{/if}
		{#if runs && runs.length > 0}
			<button
				aria-expanded={open}
				aria-controls="{id}-checks"
				aria-label="What the checks of #{pull.number} found"
				onclick={() => (open = !open)}
			>
				<IconOpen aria-hidden="true" />
			</button>
		{/if}
	</div>
	{#if found && found.links.length > 0}
		<ul role="list" class="links m-joined" aria-label="Try out #{pull.number}">
			{#each found.links as link (link.what)}
				{@const [name, Icon] = LINKS[link.what]}
				{@const older = link.sha !== pull.sha}
				<li>
					<a
						class="m-joint"
						href={link.url}
						target="_blank"
						rel="external noreferrer"
						{@attach tooltip(() =>
							older ? { text: `Built from an earlier commit, ${link.sha.slice(0, 7)}` } : undefined
						)}
					>
						<Icon aria-hidden="true" />
						{name}
						{#if link.size}<span class="size figures">{link.size}</span>{/if}
						{#if older}<span class="size">earlier</span>{/if}
					</a>
				</li>
			{/each}
		</ul>
	{/if}
	<div class="fold">
		<Fold {open} id="{id}-checks">
			<div class="told"><Checks runs={runs ?? []} page={found} /></div>
		</Fold>
	</div>
</li>

<style>
	li[id] {
		display: grid;
		grid-template-columns: 40px minmax(0, 1fr) auto;
		gap: 0 16px;
		padding: 14px 14px 16px 16px;
		scroll-margin-block: 24px;
	}

	li.aimed {
		background: color-mix(in srgb, var(--surface), var(--surface-hover) 70%);
	}

	.wave {
		display: grid;
		grid-template-columns: minmax(0, 260px) auto;
		align-items: center;
		gap: 12px;
		margin-block-start: 6px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.main {
		min-inline-size: 0;
	}

	h3 {
		font: var(--type-ui-strong);
		overflow-wrap: anywhere;
		text-wrap: pretty;
	}

	h3 a {
		color: var(--text);
		text-decoration: none;
	}

	h3 a:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	.number {
		color: var(--text-muted);
		font-weight: 500;
	}

	p {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.about {
		display: flex;
		flex-wrap: wrap;
		gap: 0 14px;
		margin-block-start: 2px;
	}

	.about a {
		color: var(--text);
		text-underline-offset: 3px;
	}

	.checks {
		margin-block-start: 6px;
		color: var(--text);
	}

	.checks.failed {
		color: var(--danger);
	}

	.links {
		flex-wrap: wrap;
		grid-column: 2 / -1;
		margin-block-start: 12px;
	}

	.links a {
		gap: 7px;
		color: var(--text);
		text-decoration: none;
	}

	.page {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		min-block-size: 32px;
		padding-inline: 12px 14px;
		border-radius: 16px;
		color: var(--text);
		font: var(--type-meta);
		text-decoration: none;
		white-space: nowrap;
		transition:
			border-radius var(--spatial-fast),
			background-color var(--effects-fast);
	}

	.page:hover {
		background: var(--surface-hover);
	}

	.page:active {
		border-radius: 8px;
	}

	.links a > :global(svg),
	.page > :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	.size {
		color: var(--text-muted);
	}

	.more {
		display: flex;
		align-items: start;
		gap: 6px;
	}

	button {
		display: grid;
		place-items: center;
		inline-size: 32px;
		block-size: 32px;
		border-radius: 16px;
		color: var(--text-muted);
		transition:
			border-radius var(--spatial-fast),
			background-color var(--effects-fast);
	}

	button:active,
	button[aria-expanded='true'] {
		border-radius: 10px;
	}

	button:hover {
		background: var(--surface-hover);
		color: var(--text);
	}

	button > :global(svg) {
		inline-size: 22px;
		block-size: 22px;
		transition: rotate var(--spatial-fast);
	}

	[aria-expanded='true'] > :global(svg) {
		rotate: 180deg;
	}

	.fold {
		grid-column: 2 / -1;
	}

	.told {
		padding-block: 16px 4px;
	}

	@media (max-width: 760px) {
		li[id] {
			grid-template-columns: 40px minmax(0, 1fr) 40px;
			gap: 0 12px;
			padding-inline: 12px 8px;
		}

		.links {
			grid-column: 1 / -1;
		}

		.page {
			display: none;
		}

		button {
			inline-size: 40px;
			block-size: 40px;
		}
	}
</style>
