<script lang="ts" module>
	export interface AccountTriggerProps {
		onclick: (event: MouseEvent) => void;
		'aria-expanded': boolean;
		'aria-haspopup': 'dialog' | 'menu';
		'aria-controls'?: string;
		style?: string;
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import IconCaretRight from '~icons/ph/caret-right';
	import IconArrowsLeftRight from '~icons/ph/arrows-left-right';
	import IconUserPlus from '~icons/ph/user-plus';
	import IconSignOut from '~icons/ph/sign-out';
	import { AnotherTabSilent } from '#lib/data/silentTabs.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Banner from '#lib/ui/Banner.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import Popover, { type PopoverPlacement } from '#lib/ui/Popover.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';
	import { internalHref } from '#lib/ui/types.ts';
	import type { AccountModel } from './account.ts';
	import { secondaryDestinations } from '#lib/ui/destinations.ts';
	import { shellHref } from './nav.ts';
	import { onPageLeft } from './pageLeft.ts';
	import { shell } from './shell.svelte.ts';
	import { compact } from '#lib/ui/media.ts';

	interface Props {
		model: AccountModel;
		/** The opener; spread the given props on a button. */
		trigger: Snippet<[AccountTriggerProps]>;
		/** Anchor side on wider screens (a sheet on phones). */
		placement?: PopoverPlacement;
		/** Lists Settings, where no navigation beside the page does (phones, the rail). */
		destinations?: boolean;
	}

	let { model, trigger, placement = 'bottom-end', destinations = false }: Props = $props();

	let pending = $state<string>();
	let error = $state<string>();
	let signOutOpen = $state(false);
	let signingOut = false;

	const active = $derived(model.accounts.find((a) => a.id === model.activeId));
	const addHref = $derived(internalHref(model.addAccountHref));
	/* The Profile opens from the account card. */
	const settingsOnly = secondaryDestinations.filter((item) => item.id !== 'profile');

	async function run(key: string, action: () => Promise<void>) {
		pending = key;
		error = undefined;
		try {
			await action();
		} catch {
			error = m.ui_error_generic();
		} finally {
			pending = undefined;
		}
	}

	function close() {
		shell.accountOpen = false;
	}

	/* One going on keeps its dialog, which says so if it fails. */
	onPageLeft(() => (signOutOpen &&= signingOut));

	function openProfile() {
		close();
		model.openProfile();
	}
</script>

{#snippet content()}
	<div class="menu">
		{#if error}<Banner tone="danger" message={error} role="alert" />{/if}

		<div class="accounts">
			{#each model.accounts as account (account.id)}
				{#if account.id === model.activeId}
					<!-- The account card opens the Profile, on the career in view. -->
					<button type="button" class="card active" onclick={openProfile}>
						<Avatar name={account.name} src={account.photo} size={44} />
						<span class="names">
							<span class="name">{account.name}</span>
							<span class="email">{account.email}</span>
							{#if account.careers}<span class="email">{account.careers}</span>{/if}
						</span>
						<!-- Beside the sidebar, its own Profile entry is the way there: no chevron here. -->
						{#if destinations}<IconCaretRight class="chevron" aria-hidden="true" />{/if}
						<span class="sr-only">{m.shell_open_profile()}</span>
					</button>
				{:else}
					<button
						type="button"
						class="card other"
						onclick={() => run(account.id, () => model.switchAccount(account.id))}
					>
						<Avatar name={account.name} src={account.photo} size={36} tone="neutral" />
						<span class="names">
							<span class="name">{account.name}</span>
							<span class="email">{account.email}</span>
						</span>
						<span class="mark" aria-hidden="true">
							{#if pending === account.id}<Spinner size={16} />{:else}<IconArrowsLeftRight />{/if}
						</span>
						<span class="sr-only">{m.shell_switch_account({ name: account.name })}</span>
					</button>
				{/if}
			{/each}
		</div>

		<ul class="links" role="list">
			{#if destinations}
				{#each settingsOnly as destination (destination.id)}
					<li>
						<a class="link" href={shellHref(destination.path)} onclick={close}>
							<destination.icon aria-hidden="true" />
							{destination.label()}
						</a>
					</li>
				{/each}
			{/if}
			{#if addHref}
				<li>
					<a class="link" href={addHref} onclick={close}>
						<IconUserPlus aria-hidden="true" />
						{m.shell_add_account()}
					</a>
				</li>
			{/if}
			<li>
				<button type="button" class="link danger" onclick={() => (signOutOpen = true)}>
					<IconSignOut aria-hidden="true" />
					{m.shell_sign_out()}
				</button>
			</li>
		</ul>
	</div>
{/snippet}

{#if compact.current}
	{@render trigger({
		onclick: () => (shell.accountOpen = true),
		'aria-expanded': shell.accountOpen,
		'aria-haspopup': 'dialog'
	})}
	<Overlay
		bind:open={shell.accountOpen}
		title={m.shell_accounts_title()}
		subtitle={m.shell_accounts_count({ count: model.accounts.length })}
	>
		{@render content()}
	</Overlay>
{:else}
	<Popover
		{trigger}
		bind:open={shell.accountOpen}
		{placement}
		label={m.shell_accounts_title()}
		width="340px"
		onopen={(surface) => surface.querySelector<HTMLElement>('button, a')?.focus()}
	>
		{@render content()}
	</Popover>
{/if}

{#if active}
	<ConfirmDialog
		bind:open={signOutOpen}
		title={m.shell_sign_out_title({ name: active.name })}
		message={m.shell_sign_out_message()}
		confirmLabel={m.shell_sign_out()}
		tone="danger"
		errorMessage={(error) =>
			error instanceof AnotherTabSilent ? m.shell_sign_out_other_tab() : m.ui_error_generic()}
		onconfirm={async () => {
			signingOut = true;
			try {
				await model.signOut(active.id);
				close();
			} finally {
				signingOut = false;
			}
		}}
	/>
{/if}

<style>
	.menu {
		display: grid;
		gap: 10px;
	}

	.accounts {
		display: grid;
		gap: 6px;
	}

	.card {
		border-radius: var(--r-lg);
	}

	.active {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 14px 12px 14px 14px;
		background: var(--surface-sunken);
		color: var(--text);
		box-shadow: inset 0 0 0 1px var(--hairline);
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	.active .names {
		flex: 1;
	}

	.active :global(.chevron) {
		flex: none;
		inline-size: 18px;
		block-size: 18px;
		color: var(--text-muted);
	}

	@media (hover: hover) {
		.active:hover {
			background: var(--state-hover);
			transition-duration: 0s;
		}
	}

	.names {
		display: grid;
		min-inline-size: 0;
		text-align: start;
	}

	.name {
		min-inline-size: 0;
		font: var(--type-title-s);
		font-size: 1rem;
		letter-spacing: var(--track-title-s);
	}

	.email {
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.mark {
		display: grid;
		place-items: center;
		inline-size: calc(20px * var(--icon-scale));
		flex-shrink: 0;
	}

	.mark :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	.other {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 12px;
		color: var(--text);
		box-shadow: inset 0 0 0 1px var(--hairline);
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	.other .name {
		font: var(--type-ui-strong);
	}

	.other .names {
		flex: 1;
	}

	.other .mark {
		color: var(--text-muted);
	}

	@media (hover: hover) {
		.other:hover {
			background: var(--state-hover);
			transition-duration: 0s;
		}
	}

	.links {
		display: grid;
		gap: 1px;
		margin: 0;
		padding: 6px 0 0;
		border-block-start: 1px solid var(--hairline);
		list-style: none;
	}

	.link {
		display: flex;
		align-items: center;
		gap: 12px;
		inline-size: 100%;
		min-block-size: var(--control-h);
		padding: 0 12px;
		border-radius: var(--r-sm);
		color: var(--text);
		font: var(--type-ui);
		text-decoration: none;
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	.link :global(svg) {
		inline-size: var(--icon);
		block-size: var(--icon);
		color: var(--text-muted);
	}

	@media (hover: hover) {
		.link:hover {
			background: var(--state-hover);
			transition-duration: 0s;
		}
	}

	.danger,
	.danger :global(svg) {
		color: var(--danger);
	}

	/*
	 * A phone's page zoomed to 200% or 300% leaves the text a word beside the picture and the arrow, or
	 * nothing: it takes the whole card under them, and an address longer than that goes on below.
	 */
	@media (width < 260px) {
		.active,
		.other {
			flex-wrap: wrap;
			justify-content: space-between;
		}

		.active .names,
		.other .names {
			flex: 1 0 100%;
			order: 1;
		}

		.name,
		.email {
			overflow-wrap: anywhere;
			white-space: normal;
		}
	}

	/* A page zoomed to 300%: as wide as the sheet, and the links' room is their words'. */
	@media (width < 200px) {
		.menu {
			grid-template-columns: minmax(0, 1fr);
		}

		/* The picture and the arrow keep to one line. */
		.active,
		.other {
			column-gap: 8px;
		}

		.link {
			padding-inline: 0;
		}

		.link :global(svg) {
			display: none;
		}
	}
</style>
