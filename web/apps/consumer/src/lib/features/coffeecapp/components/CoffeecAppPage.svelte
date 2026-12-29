<!--
	CoffeecApp, the campus water dispensers' wallet: signed out, the sign-in (and sign-up, and the
	password reset); signed in, the balance and the dispensers, top-ups, the key fob, the account and
	its cards. A link CoffeecApp ended, or that gives no answer, leaves what was last read in place, with
	the way to sign in again above it. Search links land on a part of the page with a hash (`#top-up`, `#link-tag`).
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { session, type SessionScope } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import Button from '#lib/ui/Button.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import {
		isBelowDispenserMinimum,
		isCoffeecAppSection,
		type CoffeecAppSection
	} from '../model.ts';
	import { accountOptions } from '../queries.ts';
	import { followLink, isLinkEnded } from '../session.ts';
	import AccountPanel from './AccountPanel.svelte';
	import CardsPanel from './CardsPanel.svelte';
	import DispenserDialog from './DispenserDialog.svelte';
	import SignInPanel from './SignInPanel.svelte';
	import TagPanel from './TagPanel.svelte';
	import TopUpPanel from './TopUpPanel.svelte';
	import WalletPanel from './WalletPanel.svelte';

	const scope = $derived(session.current);
	const account = query(() => (scope ? accountOptions(scope) : undefined));
	const locale = $derived(getLocale());
	const ended = $derived(isLinkEnded(account.error));
	const offline = $derived(account.error?.kind === 'offline');
	/** The student chose to link the account again, though it isn't sure that the link has ended. */
	let relinking = $state(false);

	let dispenser = $state<DispenserDialog>();
	let tagPanel = $state<TagPanel>();
	/** The section the address's hash names, until the account is there to act on it. */
	let action = $state<CoffeecAppSection | null>(null);

	$effect(() => (scope ? followLink(scope) : undefined));

	$effect(() => {
		if (!account.error) relinking = false;
	});

	// The way on is above what the student was using: a top-up, say, that found the link ended.
	let shown = false;
	$effect(() => {
		const lost = ended && shown;
		shown = !!account.data && !account.error;
		if (lost && !document.querySelector('dialog[open]')) void scrollToPanel('sign-in', false);
	});

	function linkAgain() {
		relinking = true;
		void scrollToPanel('sign-in');
	}

	async function scrollToPanel(id: string, focus = true) {
		await tick();
		const target = document.getElementById(id);
		if (!target) return;
		const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
		target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
		if (focus)
			target.querySelector<HTMLElement>('input, button, a[href]')?.focus({ preventScroll: true });
	}

	// On arrival, and when a search result links here again while the page is open.
	afterNavigate(() => {
		const hash = location.hash.slice(1);
		action = isCoffeecAppSection(hash) ? hash : null;
	});

	$effect(() => {
		const current = action;
		if (!current || !account.data || ended || !dispenser || !tagPanel) return;
		action = null;
		replaceState(resolve('/(app)/services/coffeecapp'), page.state);
		switch (current) {
			case 'dispenser':
				void dispenser.show();
				break;
			case 'link-tag':
				tagPanel.link();
				break;
			case 'top-up':
			case 'cards':
				void scrollToPanel(current);
		}
	});
</script>

<svelte:head>
	<title>{m.coffeecapp_title()} · {m.app_name()}</title>
</svelte:head>

<Page width="dashboard">
	<PageHeader
		title={m.coffeecapp_title()}
		subtitle={account.data ? undefined : m.coffeecapp_subtitle()}
		back={{ href: shellHref('services'), label: m.shell_services() }}
	/>

	{#if !scope || (account.data === undefined && !account.error)}
		<div class="layout" role="status" aria-busy="true" aria-label={m.coffeecapp_loading()}>
			<div class="column">
				<Skeleton height="13rem" />
				<Skeleton height="18rem" />
			</div>
			<div class="column">
				<Skeleton height="16rem" />
			</div>
		</div>
	{:else if !account.data}
		{#if !account.error}
			<SignInPanel {scope} />
		{:else}
			{@render notice(scope, 'page')}
		{/if}
	{:else}
		{@const { uid, info, tagUid } = account.data}
		{#if account.error}
			{@render notice(scope, 'stale')}
		{/if}
		<!-- Another account's CoffeecApp is another page: nothing typed or open carries over. -->
		{#key scope.account.id}
			<div class="layout">
				<div class="column">
					<WalletPanel
						wallet={info.wallet}
						{ended}
						updatedAt={account.updatedAt}
						{locale}
						refreshing={account.refreshing}
						onrefresh={() => account.refresh()}
						ondispenser={() => void dispenser?.show()}
						ontopup={() => void scrollToPanel('top-up')}
					/>
					<div hidden={ended}><TopUpPanel {scope} {uid} {info} {locale} {ended} /></div>
					<TagPanel bind:this={tagPanel} {scope} {tagUid} {ended} />
				</div>
				<aside class="column">
					<CardsPanel {scope} cards={info.ccards} {ended} />
					<AccountPanel {scope} {info} {locale} {ended} />
				</aside>
			</div>
			<DispenserDialog
				bind:this={dispenser}
				{scope}
				{uid}
				{locale}
				lowBalance={isBelowDispenserMinimum(info.wallet)}
				ontopup={() => void scrollToPanel('top-up')}
			/>
		{/key}
	{/if}
</Page>

<!-- What became of the link, and the ways on: signing in again, always; trying again while that may do. -->
{#snippet notice(scope: SessionScope, variant: 'page' | 'stale')}
	{#if ended || relinking}
		<div id="sign-in">
			<SignInPanel
				{scope}
				reason={ended ? m.coffeecapp_link_ended() : undefined}
				onlinked={() => (relinking = false)}
			/>
		</div>
	{:else}
		<ErrorState
			{variant}
			message={offline && account.error ? errorMessage(account.error) : m.common_link_unclear()}
			updatedAt={account.data && account.updatedAt ? new Date(account.updatedAt) : undefined}
			onretry={() => account.refresh()}
			retrying={account.refreshing}
			action={offline ? undefined : again}
		/>
		{#snippet again()}
			<Button variant="ghost" size={variant === 'stale' ? 'sm' : 'md'} onclick={linkAgain}>
				{m.common_link_again()}
			</Button>
		{/snippet}
	{/if}
{/snippet}

<style>
	.layout {
		display: grid;
		gap: var(--sp-4);
		align-items: start;
	}

	/*
	 * By the page's own width, which the panes beside it narrow, and by the size of the text: the
	 * balance keeps the wider column.
	 */
	@container page (width >= 45rem) {
		.layout {
			grid-template-columns: minmax(0, 1fr) minmax(18.75rem, 32%);
		}
	}

	/* Without container queries (Chrome before 105): where the window leaves that with the sidebar open. */
	@supports not (container-type: inline-size) {
		@media (min-width: 80rem) {
			.layout {
				grid-template-columns: minmax(0, 1fr) minmax(18.75rem, 32%);
			}
		}
	}

	.column {
		display: grid;
		gap: var(--sp-4);
		min-inline-size: 0;
	}
</style>
