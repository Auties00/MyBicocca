<!--
	CoffeecApp, the campus water dispensers' wallet: signed out, the sign-in (and sign-up, and the
	password reset); signed in, the balance and the dispensers, top-ups, the key fob, the account and
	its cards. In one column the balance and the top-up come first and the rest has pages of its own
	(`?view=tag`, `cards`, `account`). A link CoffeecApp ended, or that gives no answer, leaves what was last read in place, with
	the way to sign in again above it. Search links land on a part of the page with a hash (`#top-up`, `#link-tag`).
-->
<script lang="ts">
	import { tick } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconNfc from '~icons/ph/contactless-payment';
	import IconCreditCard from '~icons/ph/credit-card';
	import IconUser from '~icons/ph/user-circle';
	import { afterNavigate, goto, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { CoffeecAppUserInfo } from '@mybicocca/data-api/coffeecapp';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { session, type SessionScope } from '#lib/data/session.svelte.ts';
	import { letterKey } from '#lib/ui/letterKey.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import Button from '#lib/ui/Button.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import { holdPage } from '#lib/ui/holdPage.ts';
	import IconButton from '#lib/ui/IconButton.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import { expanded } from '#lib/ui/media.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import StatusChip from '#lib/ui/StatusChip.svelte';
	import { coffeecAppHref, coffeecAppPart, type CoffeecAppPart } from '../links.ts';
	import {
		isBelowDispenserMinimum,
		isCoffeecAppSection,
		type CoffeecAppSection
	} from '../model.ts';
	import { formatPhone } from '../phone.ts';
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
	let action = $state<CoffeecAppSection | CoffeecAppPart | null>(null);

	/** Beside the balance and the top-up there is room for the rest. The style decides it; this reports it. */
	let wide = $state(expanded.current);
	/** In one column, room for the balance beside the top-up. */
	let pair = $state(false);
	let measured = $state(false);
	const measure: Attachment<HTMLElement> = (layout) => {
		const read = () => {
			const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
			const beside = getComputedStyle(layout).gridTemplateColumns.split(' ').length > 1;
			wide = beside;
			measured = true;
			pair = !beside && layout.clientWidth >= Math.max(600, 37.5 * rem);
		};
		/* At once, before it is drawn: the observer's first word then changes nothing. */
		read();
		const observer = new ResizeObserver(read);
		observer.observe(layout);
		return () => observer.disconnect();
	};

	/** The part the address names; in one column it is the page. */
	const named = $derived(coffeecAppPart(page.url.searchParams.get('view')));
	const alone = $derived(wide || !account.data ? undefined : named);
	const partTitles: Record<CoffeecAppPart, () => string> = {
		tag: m.coffeecapp_tag,
		cards: m.coffeecapp_cards,
		account: m.coffeecapp_account
	};

	const unverified = (info: CoffeecAppUserInfo) =>
		(!!info.phone && !info.phoneVerified) || (!!info.email && !info.emailVerified);

	/* Spins for a refresh the student asked for. */
	let refreshing = $state(false);

	async function refresh() {
		refreshing = true;
		try {
			await account.refresh();
		} finally {
			refreshing = false;
		}
	}

	const canPay = $derived(!!account.data && !ended && !alone);
	letterKey({
		key: 'd',
		label: m.coffeecapp_dispenser_use,
		when: () => canPay,
		run: () => void dispenser?.show()
	});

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

	/* The sign-in form gives way to the account in a page still scrolled for the keyboard. */
	let hadAccount: boolean | undefined;
	$effect.pre(() => {
		const now = !!account.data;
		if (now && hadAccount === false) holdPage();
		hadAccount = now;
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
		action = isCoffeecAppSection(hash) ? hash : (named ?? null);
	});

	$effect(() => {
		const current = action;
		if (!current || !account.data || ended || !dispenser || !tagPanel || !measured) return;
		action = null;
		const part = current === 'link-tag' ? 'tag' : coffeecAppPart(current);
		if (part && !wide) {
			if (part !== named || location.hash) void goto(coffeecAppHref(part), { replace: true });
		} else if (current !== part) replaceState(resolve('/(app)/services/coffeecapp'), page.state);
		switch (current) {
			case 'dispenser':
				void dispenser.show();
				break;
			case 'link-tag':
				tagPanel.link();
				break;
			case 'top-up':
				void scrollToPanel(current);
				break;
			case 'tag':
			case 'cards':
			case 'account':
				if (wide) void scrollToPanel(current);
		}
	});
</script>

<svelte:head>
	<title>{alone ? `${partTitles[alone]()} · ` : ''}{m.coffeecapp_title()} · {m.app_name()}</title>
</svelte:head>

<!-- Below 1024 px a pull refreshes, in place of the button. -->
<PullToRefresh onrefresh={refresh} {refreshing}>
	<Page width="dashboard" focusOnQuery={!wide}>
		<PageHeader
			title={alone ? partTitles[alone]() : m.coffeecapp_title()}
			subtitle={account.data ? undefined : m.coffeecapp_subtitle()}
			back={alone
				? { href: coffeecAppHref(), label: m.coffeecapp_title() }
				: { href: shellHref('services'), label: m.shell_services() }}
			iconActions
		>
			{#snippet actions()}
				{#if expanded.current && account.data && !ended}
					<IconButton
						icon={IconArrowClockwise}
						label={m.coffeecapp_refresh()}
						variant="outline"
						loading={refreshing}
						onclick={refresh}
					/>
				{/if}
			{/snippet}
		</PageHeader>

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
				<!-- What has no place in one column waits out of sight, with what was begun in it. -->
				<div class="layout" {@attach measure}>
					<div
						class={['column', { pair: pair && !alone }]}
						hidden={alone === 'cards' || alone === 'account'}
					>
						<div hidden={alone !== undefined}>
							<WalletPanel
								wallet={info.wallet}
								{ended}
								updatedAt={account.updatedAt}
								{locale}
								ondispenser={() => void dispenser?.show()}
								ontopup={() => void scrollToPanel('top-up')}
							/>
						</div>
						<div hidden={ended || alone !== undefined}>
							<TopUpPanel {scope} {uid} {info} {locale} ended={ended || alone !== undefined} />
						</div>
						<div hidden={!wide && alone !== 'tag'}>
							<TagPanel bind:this={tagPanel} {scope} {tagUid} {ended} alone={alone === 'tag'} />
						</div>
					</div>
					<aside class="column" hidden={!wide && alone !== 'cards' && alone !== 'account'}>
						<div hidden={!wide && alone !== 'cards'}>
							<CardsPanel {scope} cards={info.ccards} {ended} alone={alone === 'cards'} />
						</div>
						<div hidden={!wide && alone !== 'account'}>
							<AccountPanel {scope} {info} {locale} {ended} alone={alone === 'account'} />
						</div>
					</aside>
					{#if !wide && !alone}
						<ListGroup label={m.coffeecapp_title()}>
							<ListRow
								icon={IconNfc}
								title={m.coffeecapp_tag()}
								meta={tagUid ? m.coffeecapp_row_linked() : m.coffeecapp_row_not_linked()}
								href={coffeecAppHref('tag')}
							/>
							<ListRow
								icon={IconCreditCard}
								title={m.coffeecapp_cards()}
								meta={String(info.ccards.length)}
								metaEnd
								href={coffeecAppHref('cards')}
							/>
							<ListRow
								icon={IconUser}
								title={m.coffeecapp_account()}
								description={info.phone ? formatPhone(info.phone.replace(/[\s-]/g, '')) : undefined}
								badge={unverified(info) ? toVerify : undefined}
								href={coffeecAppHref('account')}
							/>
						</ListGroup>
					{/if}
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
</PullToRefresh>

{#snippet toVerify()}
	<StatusChip size="sm" status="warning" label={m.coffeecapp_not_verified()} />
{/snippet}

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
		grid-template-columns: minmax(0, 1fr);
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
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-4);
		min-inline-size: 0;
	}

	.column[hidden] {
		display: none;
	}

	/* Equally high, side by side. */
	.pair {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.pair > :global(div:not([hidden])) {
		display: grid;
	}

	/* What is left over goes between the balance and its button, not into the button. */
	.pair :global(#balance) {
		align-content: space-between;
	}
</style>
