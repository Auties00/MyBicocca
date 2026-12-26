<script lang="ts">
	import type { Snippet } from 'svelte';
	import IconArrowLeft from '~icons/ph/arrow-left';
	import IconCaretUpDown from '~icons/ph/caret-up-down';
	import IconMagnifyingGlass from '~icons/ph/magnifying-glass';
	import IconSidebar from '~icons/ph/sidebar-simple';
	import { m } from '#lib/paraglide/messages.js';
	import Avatar from '#lib/ui/Avatar.svelte';
	import {
		primaryDestinations,
		secondaryDestinations,
		type Destination,
		type DestinationId
	} from '#lib/ui/destinations.ts';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Kbd from '#lib/ui/Kbd.svelte';
	import Wordmark from '#lib/ui/Wordmark.svelte';
	import { PREVIEW_STUDENT } from './previewData.ts';

	export type PreviewShellClass = 'compact' | 'medium' | 'expanded';

	interface Props {
		sizeClass: PreviewShellClass;
		active: DestinationId;
		/** Shown in the mobile top bar when previewing a nested page (Profile, Library, Mensa). */
		mobileTitle?: string;
		/** Shows the mobile back arrow + title in the top bar (matches TopBar.svelte on subpages). */
		mobileBack?: boolean;
		/** Marks the avatar ring active on mobile Profile previews. */
		mobileAccountActive?: boolean;
		/** Fill height inside the preview viewport (Calendar fills 100%). */
		fill?: boolean;
		children: Snippet;
	}

	let {
		sizeClass,
		active,
		mobileTitle,
		mobileBack = false,
		mobileAccountActive = false,
		fill = false,
		children
	}: Props = $props();

	const mode = $derived<'tabs' | 'rail' | 'sidebar'>(
		sizeClass === 'compact' ? 'tabs' : sizeClass === 'medium' ? 'rail' : 'sidebar'
	);
	const primaryIndex = $derived(primaryDestinations.findIndex((d) => d.id === active));
	const secondaryIndex = $derived(secondaryDestinations.findIndex((d) => d.id === active));
</script>

{#snippet navItem(destination: Destination)}
	{@const current = destination.id === active}
	<li>
		<span class={['item', { current }]}>
			<span class="icon" aria-hidden="true">
				{#if current}
					<destination.iconActive />
				{:else}
					<destination.icon />
				{/if}
			</span>
			<span class="label">{destination.label()}</span>
		</span>
	</li>
{/snippet}

<!--
	Exact Carta AppShell / NavSidebar / TopBar / TabBar chrome, strictly contained inside the
	scaled virtual viewport (block-size: 100% and position: absolute instead of 100dvh / fixed).
-->
<div class={['shell', mode, { fill }]}>
	{#if mode !== 'tabs'}
		<aside class={['side', mode]} aria-hidden="true">
			<div class="brand">
				<span class="home">
					<Wordmark variant={mode === 'rail' ? 'mark' : 'full'} />
				</span>
				{#if mode === 'sidebar'}
					<IconButton
						icon={IconSidebar}
						label={m.shell_collapse_sidebar()}
						size="sm"
						onclick={() => {}}
					/>
				{/if}
			</div>

			{#if mode === 'sidebar'}
				<div class="search">
					<IconMagnifyingGlass aria-hidden="true" />
					<span class="search-text">{m.shell_search()}</span>
					<Kbd keys={['mod', 'k']} />
				</div>
			{:else}
				<div class="rail-search">
					<IconButton icon={IconMagnifyingGlass} label={m.shell_search()} onclick={() => {}} />
				</div>
			{/if}

			<div class="group" style:--index={Math.max(0, primaryIndex)}>
				<span class={['indicator', { hidden: primaryIndex < 0 }]} aria-hidden="true"></span>
				<ul class="items" role="list">
					{#each primaryDestinations as destination (destination.id)}
						{@render navItem(destination)}
					{/each}
				</ul>
			</div>

			{#if mode === 'sidebar'}
				<div class="group secondary" style:--index={Math.max(0, secondaryIndex)}>
					<span class={['indicator', { hidden: secondaryIndex < 0 }]} aria-hidden="true"></span>
					<ul class="items" role="list">
						{#each secondaryDestinations as destination (destination.id)}
							{@render navItem(destination)}
						{/each}
					</ul>
				</div>
			{/if}

			<div class="foot">
				{#if mode === 'sidebar'}
					<div class="account">
						<Avatar name={PREVIEW_STUDENT.name} size={36} />
						<span class="account-text">
							<span class="account-name" translate="no">{PREVIEW_STUDENT.name}</span>
							<span class="account-career">{PREVIEW_STUDENT.programme}</span>
						</span>
						<IconCaretUpDown class="account-caret" aria-hidden="true" />
					</div>
				{:else}
					<div class="avatar-button">
						<Avatar name={PREVIEW_STUDENT.name} size={40} />
					</div>
				{/if}
			</div>
		</aside>
	{/if}

	<div class="column">
		{#if mode === 'tabs'}
			<header class="topbar">
				<div class={['lead', { back: mobileBack }]}>
					{#if mobileBack}
						<span class="back-icon"><IconArrowLeft aria-hidden="true" /></span>
						{#if mobileTitle}
							<span class="top-title">{mobileTitle}</span>
						{/if}
					{:else}
						<Wordmark />
					{/if}
				</div>
				<div class="trail">
					<span class="trail-icon"><IconMagnifyingGlass aria-hidden="true" /></span>
					<span class={['top-avatar', { current: mobileAccountActive }]}>
						<Avatar name={PREVIEW_STUDENT.name} size={34} />
					</span>
				</div>
			</header>
		{/if}

		<div class="main">
			{@render children()}
		</div>
	</div>

	{#if mode === 'tabs'}
		<nav
			class="tabbar"
			style:--index={Math.max(0, primaryIndex)}
			style:--tab-count={primaryDestinations.length}
			aria-hidden="true"
		>
			<span class={['tab-indicator', { hidden: primaryIndex < 0 }]} aria-hidden="true"></span>
			{#each primaryDestinations as destination (destination.id)}
				{@const current = destination.id === active}
				<span class={['tab', { current }]}>
					<span class="tab-icon" aria-hidden="true">
						{#if current}
							<destination.iconActive />
						{:else}
							<destination.icon />
						{/if}
					</span>
					<span class="tab-label">{destination.label()}</span>
				</span>
			{/each}
		</nav>
	{/if}
</div>

<style>
	.shell {
		--shell-content-top: var(--sp-2);
		--shell-inset-top: var(--topbar-h);
		--shell-inset-bottom: 0px;
		--nav-w: 0px;
		position: relative;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		inline-size: 100%;
		block-size: 100%;
		background: var(--bg);
		color: var(--text);
		overflow: hidden;
	}

	.tabs {
		--shell-inset-top: 0px;
		--shell-inset-bottom: calc(var(--tabbar-h) + 10px);
		grid-template-columns: minmax(0, 1fr);
	}

	.rail {
		--nav-w: var(--rail-w);
		--navigation-pane-padding: var(--sp-2);
	}

	.sidebar {
		--nav-w: var(--sidebar-w);
	}

	.column {
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
		min-block-size: 0;
		block-size: 100%;
		overflow: hidden;
	}

	.main {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
		min-block-size: 0;
		overflow: hidden;
		padding-block-start: var(--shell-content-top);
	}

	.tabs .main {
		padding-block: 0 var(--shell-inset-bottom);
	}

	.fill .main {
		padding-block: 0;
	}

	/* The preview is as high as its frame, not as the window: its page takes what the frame leaves. */
	.fill .main :global([data-page-fill]) {
		flex: 1;
		min-block-size: 0;
	}

	/* --- NavSidebar / Navigation Rail (exact tokens from NavSidebar.svelte) --- */
	.side {
		--item-h: 40px;
		--gap: 2px;
		display: flex;
		flex-direction: column;
		gap: 4px;
		block-size: 100%;
		padding: 12px var(--navigation-pane-padding) 12px;
		box-shadow: inset -1px 0 0 var(--navigation-pane-divider);
		overflow: hidden;
	}

	.side.sidebar {
		inline-size: var(--sidebar-w);
	}

	.side.rail {
		--item-h: 60px;
		--gap: 4px;
		inline-size: var(--rail-w);
		align-items: stretch;
	}

	.brand {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		min-block-size: 44px;
		padding-inline: 8px 0;
		margin-block-end: 8px;
	}

	.rail .brand {
		flex-direction: column;
		justify-content: center;
		padding: 4px 0 0;
		gap: 10px;
	}

	.home {
		display: flex;
		align-items: center;
		min-block-size: 36px;
	}

	.search {
		display: flex;
		align-items: center;
		gap: 10px;
		min-block-size: 38px;
		margin-block-end: 12px;
		padding: 0 8px 0 12px;
		border-radius: var(--r-sm);
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--hairline);
		color: var(--text-muted);
		font: var(--type-ui);
		font-weight: 400;
	}

	.search :global(svg) {
		inline-size: 17px;
		block-size: 17px;
	}

	.search-text {
		flex: 1;
		text-align: start;
	}

	.rail-search {
		display: grid;
		place-items: center;
		margin-block-end: 8px;
	}

	.group {
		--pad-top: 0px;
		position: relative;
	}

	.items {
		position: relative;
		display: grid;
		gap: var(--gap);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.secondary {
		--pad-top: 12px;
		margin-block-start: 12px;
		padding-block-start: var(--pad-top);
		border-block-start: 1px solid var(--hairline);
	}

	.indicator {
		position: absolute;
		inset-inline: 0;
		inset-block-start: var(--pad-top);
		block-size: var(--item-h);
		border-radius: var(--r-sm);
		background: var(--container);
		transform: translateY(calc(var(--index) * (var(--item-h) + var(--gap))));
		transition: transform var(--dur-spring) var(--spring-standard);
	}

	.rail .indicator {
		inset-inline: 50%;
		inline-size: 56px;
		block-size: 32px;
		margin-inline-start: -28px;
		margin-block-start: 6px;
		border-radius: var(--r-pill);
	}

	.hidden {
		opacity: 0;
	}

	.item {
		position: relative;
		display: flex;
		align-items: center;
		gap: 12px;
		block-size: var(--item-h);
		padding-inline: 10px;
		border-radius: var(--r-sm);
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.item.current {
		color: var(--on-container);
		font-weight: 600;
	}

	.icon {
		display: grid;
		place-items: center;
	}

	.icon :global(svg) {
		inline-size: var(--icon);
		block-size: var(--icon);
	}

	.rail .item {
		flex-direction: column;
		justify-content: flex-start;
		gap: 4px;
		padding: 6px 0 0;
		font-size: 0.75rem;
		font-weight: 500;
	}

	.rail .icon {
		inline-size: 56px;
		block-size: 32px;
		border-radius: var(--r-pill);
	}

	.rail .current {
		color: var(--text);
		font-weight: 600;
	}

	.rail .current .icon {
		color: var(--on-container);
	}

	.rail .label {
		max-inline-size: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.foot {
		display: grid;
		margin-block-start: auto;
		padding-block-start: 12px;
	}

	.rail .foot {
		justify-items: center;
	}

	.account {
		display: flex;
		align-items: center;
		gap: 10px;
		inline-size: 100%;
		padding: 8px;
		border-radius: var(--r-md);
		text-align: start;
	}

	.account-text {
		flex: 1;
		display: grid;
		min-inline-size: 0;
	}

	.account-name {
		font: var(--type-ui-strong);
	}

	.account-career {
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.account :global(.account-caret) {
		inline-size: 16px;
		block-size: 16px;
		color: var(--text-subtle);
	}

	.avatar-button {
		display: grid;
		place-items: center;
		inline-size: 48px;
		block-size: 48px;
	}

	/* --- Phone TopBar (exact tokens from TopBar.svelte) --- */
	.topbar {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		block-size: var(--topbar-h);
		padding-inline: 12px 8px;
		background: var(--bg);
	}

	.lead {
		display: flex;
		align-items: center;
		gap: 6px;
		min-inline-size: 0;
	}

	.back-icon,
	.trail-icon {
		display: grid;
		place-items: center;
		inline-size: 40px;
		block-size: 40px;
		color: var(--text);
	}

	.back-icon :global(svg),
	.trail-icon :global(svg) {
		inline-size: 20px;
		block-size: 20px;
	}

	.top-title {
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.trail {
		display: flex;
		align-items: center;
		gap: 2px;
	}

	.top-avatar {
		display: grid;
		place-items: center;
		inline-size: 44px;
		block-size: 44px;
	}

	.top-avatar.current :global(.avatar) {
		box-shadow:
			0 0 0 2px var(--bg),
			0 0 0 4px var(--accent);
	}

	/* --- Phone Floating Pill TabBar (exact tokens from TabBar.svelte, scoped absolute) --- */
	.tabbar {
		--icon-scale: 1;
		position: absolute;
		inset-inline: 0;
		inset-block-end: 10px;
		z-index: var(--z-nav);
		display: grid;
		grid-template-columns: repeat(var(--tab-count), minmax(0, 1fr));
		inline-size: max-content;
		min-inline-size: min(calc(64px * var(--tab-count) + 8px), 100% - 20px);
		max-inline-size: calc(100% - 20px);
		block-size: var(--tabbar-h);
		margin-inline: auto;
		padding-inline: 4px;
		border-radius: var(--r-xl);
		background: var(--veil-raised);
		-webkit-backdrop-filter: var(--veil-filter);
		backdrop-filter: var(--veil-filter);
		box-shadow: var(--elev-3), var(--inner-light);
	}

	.tab-indicator {
		position: absolute;
		inset-block-start: 8px;
		inset-inline-start: 4px;
		inline-size: calc((100% - 8px) / var(--tab-count));
		block-size: 30px;
		transform: translateX(calc(var(--index) * 100%));
		transition: transform var(--dur-spring) var(--spring-standard);
	}

	.tab-indicator::before {
		content: '';
		position: absolute;
		inset-block: 0;
		inset-inline: max(0px, (100% - 56px) / 2);
		border-radius: var(--r-pill);
		background: var(--container);
	}

	.tab {
		position: relative;
		display: grid;
		justify-items: center;
		align-content: start;
		gap: 3px;
		padding-block-start: 8px;
		padding-inline: 6px;
		color: var(--text-muted);
		font: 600 0.6875rem / 1.2 var(--font-ui);
		letter-spacing: 0.01em;
	}

	.tab-icon {
		display: grid;
		place-items: center;
		block-size: 30px;
	}

	.tab-icon :global(svg) {
		inline-size: 22px;
		block-size: 22px;
	}

	.tab.current {
		color: var(--text);
	}

	.tab.current .tab-icon {
		color: var(--on-container);
	}

	.tab-label {
		max-inline-size: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
