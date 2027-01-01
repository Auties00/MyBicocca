<script lang="ts">
	import { page } from '$app/state';
	import IconMagnifyingGlass from '~icons/ph/magnifying-glass';
	import IconSidebar from '~icons/ph/sidebar-simple';
	import IconCaretUpDown from '~icons/ph/caret-up-down';
	import { m } from '#lib/paraglide/messages.js';
	import Avatar from '#lib/ui/Avatar.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Kbd from '#lib/ui/Kbd.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import {
		primaryDestinations,
		secondaryDestinations,
		type Destination,
		type DestinationId
	} from '#lib/ui/destinations.ts';
	import { getPageChrome } from '#lib/ui/pageChrome.svelte.ts';
	import Wordmark from '#lib/ui/Wordmark.svelte';
	import type { AccountModel } from './account.ts';
	import AccountMenu from './AccountMenu.svelte';
	import { activeDestination, shellHref } from './nav.ts';
	import { shownPath } from './pending.svelte.ts';
	import { shell } from './shell.svelte.ts';
	import { reselectDestination } from './reselect.ts';
	import { keepCurrentDestination } from './tabMemory.svelte.ts';

	interface Props {
		/** rail: icons with small labels (medium, or expanded and collapsed); sidebar: labelled list. */
		mode: 'rail' | 'sidebar';
		/** Whether the sidebar can be toggled here (expanded size class). */
		collapsible: boolean;
		account: AccountModel;
		destinationHref: (id: DestinationId) => string;
	}

	let { mode, collapsible, account, destinationHref }: Props = $props();

	const active = $derived(activeDestination(page.url.pathname));
	const reselect = reselectDestination(getPageChrome());
	/* A click is answered at once: the destination being loaded already shows as current. */
	const shown = $derived(activeDestination(shownPath()));
	const primaryIndex = $derived(primaryDestinations.findIndex((d) => d.id === shown));
	const secondaryIndex = $derived(secondaryDestinations.findIndex((d) => d.id === shown));
	const me = $derived(account.accounts.find((a) => a.id === account.activeId));
</script>

{#snippet item(destination: Destination)}
	{@const current = destination.id === shown}
	<li>
		<!-- eslint-disable svelte/no-navigation-without-resolve -- a resolved shell path or the URL last shown -->
		<a
			class={['item', { current }]}
			href={destinationHref(destination.id)}
			data-shell-destination
			onclick={destination.id === active ? reselect : keepCurrentDestination}
			aria-current={destination.id === active ? 'page' : undefined}
		>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
			<span class="icon" aria-hidden="true">
				<destination.icon class="regular" />
				<destination.iconActive class="filled" />
			</span>
			<span class="label">{destination.label()}</span>
		</a>
	</li>
{/snippet}

<nav class={['side', mode]} aria-label={m.shell_nav_label()}>
	<div class="brand">
		<a class="home" href={shellHref('calendar')} aria-label="MyBicocca">
			<Wordmark variant={mode === 'rail' ? 'mark' : 'full'} />
		</a>
		{#if collapsible}
			<IconButton
				icon={IconSidebar}
				label={mode === 'rail' ? m.shell_expand_sidebar() : m.shell_collapse_sidebar()}
				shortcut={['mod', 'b']}
				size="sm"
				tooltipPlacement={mode === 'rail' ? 'right' : 'bottom'}
				onclick={() => shell.toggleSidebar()}
			/>
		{/if}
	</div>

	{#if mode === 'sidebar'}
		<button type="button" class="search" onclick={() => (shell.paletteOpen = true)}>
			<IconMagnifyingGlass aria-hidden="true" />
			<span class="search-text">{m.shell_search()}</span>
			<Kbd keys={['mod', 'k']} />
		</button>
	{:else}
		<div class="rail-search">
			<IconButton
				icon={IconMagnifyingGlass}
				label={m.shell_search()}
				shortcut={['mod', 'k']}
				tooltipPlacement="right"
				onclick={() => (shell.paletteOpen = true)}
			/>
		</div>
	{/if}

	<div class="group" style:--index={Math.max(0, primaryIndex)}>
		<span class={['indicator', { hidden: primaryIndex < 0 }]} aria-hidden="true"></span>
		<ul class="items" role="list">
			{#each primaryDestinations as destination (destination.id)}
				{@render item(destination)}
			{/each}
		</ul>
	</div>

	{#if mode === 'sidebar'}
		<div class="group secondary" style:--index={Math.max(0, secondaryIndex)}>
			<span class={['indicator', { hidden: secondaryIndex < 0 }]} aria-hidden="true"></span>
			<ul class="items" role="list">
				{#each secondaryDestinations as destination (destination.id)}
					{@render item(destination)}
				{/each}
			</ul>
		</div>
	{/if}

	<div class="foot">
		{#if me}
			<AccountMenu
				model={account}
				placement={mode === 'rail' ? 'right-end' : 'top-start'}
				destinations={mode === 'rail'}
			>
				{#snippet trigger(props)}
					{#if mode === 'sidebar'}
						<button type="button" class="account" {...props}>
							<Avatar name={me.name} src={me.photo} size={36} />
							<span class="account-text">
								<span class="account-name">{me.name}</span>
								{#if me.careers}<span class="account-career">{me.careers}</span>{/if}
							</span>
							<IconCaretUpDown class="account-caret" aria-hidden="true" />
						</button>
					{:else}
						<button
							type="button"
							class="avatar-button"
							{...props}
							aria-label={m.shell_account_menu({ name: me.name })}
							{@attach tooltip(me.name, { placement: 'right' })}
						>
							<Avatar name={me.name} src={me.photo} size={40} />
						</button>
					{/if}
				{/snippet}
			</AccountMenu>
		{/if}
	</div>
</nav>

<style>
	.side {
		--item-h: 40px;
		--gap: 2px;
		position: sticky;
		inset-block-start: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
		/*
		 * No higher than the window as it is measured (viewport.ts): once its bar has folded away, Chrome on
		 * a tablet can leave `100dvh` higher than the window until the bar moves again, and the account's
		 * button, at the rail's foot, stood below the edge with nothing to scroll.
		 */
		block-size: min(100dvh, var(--fixed-height, 100dvh));
		padding: 12px var(--navigation-pane-padding) max(12px, var(--safe-bottom));
		/* Clear of an iPhone's camera housing when it lies on that side. */
		padding-inline-start: calc(var(--navigation-pane-padding) + var(--safe-left));
		overflow-y: auto;
		scrollbar-width: none;
		box-shadow: inset -1px 0 0 var(--navigation-pane-divider);
	}

	/*
	 * Nor lower in Firefox: on an Android tablet turned upright with its bar folded away, 100dvh stays 66 to 93px
	 * less than the screen shows until the bar comes back (Firefox 162, Android 9 and 10, CI run 53067823098).
	 * Not on a computer: `--fixed-height` comes a frame after the window changed, and a window drawn lower would
	 * have a scrollbar for that frame.
	 */
	@media (pointer: coarse) {
		@supports (-moz-appearance: none) {
			.side {
				block-size: var(--fixed-height, 100dvh);
			}
		}
	}

	.sidebar {
		inline-size: calc(var(--sidebar-w) + var(--safe-left));
	}

	.rail {
		--item-h: 60px;
		--gap: 4px;
		inline-size: calc(var(--rail-w) + var(--safe-left));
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
		padding: 4px;
		margin: -4px;
		border-radius: var(--r-sm);
		color: inherit;
		text-decoration: none;
	}

	/* Large text: the name leaves the button beside it, which grows too, its room. */
	.sidebar .home :global(.wordmark) {
		font-size: min(1.0625rem, 35px - 0.25rem);
	}

	/* Arriving from the sign-in pages, their wordmark flies into this one (authTransitions.ts). */
	@media (prefers-reduced-motion: no-preference) {
		:global(:root:active-view-transition-type(auth-enter)) .home :global(.wordmark) {
			view-transition-name: wordmark;
		}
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
		transition: box-shadow var(--dur-fast) var(--ease-out);
	}

	.search :global(svg) {
		inline-size: 17px;
		block-size: 17px;
	}

	.search-text {
		flex: 1;
		text-align: start;
	}

	@media (hover: hover) {
		.search:hover {
			box-shadow: inset 0 0 0 1px var(--hairline-strong);
			color: var(--text);
			transition-duration: 0s;
		}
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
		transition:
			transform var(--dur-spring) var(--spring-standard),
			opacity var(--dur-fast) var(--ease-out);
		pointer-events: none;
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
		text-decoration: none;
		transition:
			background-color var(--dur-fast) var(--ease-out),
			color var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.item:not(.current):hover {
			background: var(--state-hover);
			color: var(--text);
			transition-duration: 0s;
		}
	}

	.item.current {
		color: var(--on-container);
		font-weight: 600;
	}

	.icon {
		display: grid;
		place-items: center;
		transition: transform var(--dur-spring) var(--spring-pop);
	}

	.icon :global(svg) {
		grid-area: 1 / 1;
		inline-size: var(--icon);
		block-size: var(--icon);
		transition: opacity 120ms var(--ease-out);
	}

	.icon :global(.filled),
	.current .icon :global(.regular) {
		opacity: 0;
	}

	.current .icon :global(.filled) {
		opacity: 1;
	}

	.item:active .icon {
		transform: scale(0.88);
		transition-duration: var(--dur-instant);
	}

	.rail .item {
		flex-direction: column;
		justify-content: flex-start;
		gap: 4px;
		padding: 6px 0 0;
		font-size: 0.75rem;
		font-weight: 500;
	}

	.rail .item:hover {
		background: none;
	}

	.rail .icon {
		inline-size: 56px;
		block-size: 32px;
		border-radius: var(--r-pill);
		transition:
			transform var(--dur-spring) var(--spring-pop),
			background-color var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.rail .item:not(.current):hover .icon {
			background: var(--state-hover);
			transition-duration: var(--dur-spring), 0s;
		}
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
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.account:hover {
			background: var(--state-hover);
			transition-duration: 0s;
		}
	}

	.account[aria-expanded='true'] {
		background: var(--state-press);
	}

	.account-text {
		flex: 1;
		display: grid;
		min-inline-size: 0;
	}

	.account-name {
		min-inline-size: 0;
		font: var(--type-ui-strong);
	}

	.account-career {
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Darker than the muted ink on the row's hover and pressed fills, where it loses contrast. */
	@media (hover: hover) {
		.account:hover .account-career {
			color: color-mix(in oklch, var(--text-muted) 75%, var(--text));
		}
	}

	.account[aria-expanded='true'] .account-career {
		color: color-mix(in oklch, var(--text-muted) 75%, var(--text));
	}

	/*
	 * Without color-mix() (Chrome before 111, Safari before 16.2) the mix is invalid once its
	 * variables are in, and the line would take whatever colour the row inherits: the full ink.
	 */
	@supports not (color: color-mix(in oklch, red, red)) {
		@media (hover: hover) {
			.account:hover .account-career {
				color: var(--text);
			}
		}

		.account[aria-expanded='true'] .account-career {
			color: var(--text);
		}
	}

	.account :global(.account-caret) {
		inline-size: 16px;
		block-size: 16px;
		color: var(--icon-subtle);
	}

	.avatar-button {
		display: grid;
		place-items: center;
		inline-size: 48px;
		block-size: 48px;
		border-radius: 50%;
		transition: transform var(--dur-spring) var(--spring-pop);
	}

	.avatar-button:active {
		transform: scale(0.94);
		transition-duration: var(--dur-instant);
	}

	@media print {
		.side {
			display: none;
		}
	}

	/* The rail keeps its width, and its labels their size, as iOS's own bars do. */
	:global(html[data-large-text]) .rail .label {
		font-size: min(0.75rem, 12px);
	}
</style>
