<!--
	CoffeecApp, the campus water dispensers' wallet: signed out, the sign-in (and sign-up, and the
	password reset); signed in, the balance and the dispensers, top-ups, the key fob, the account and
	its cards. Search links land on a part of the page with a hash (`#top-up`, `#link-tag`).
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { shellHref } from '#lib/shell/nav.ts';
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

	let dispenser = $state<DispenserDialog>();
	let tagPanel = $state<TagPanel>();
	/** The section the address's hash names, until the account is there to act on it. */
	let action = $state<CoffeecAppSection | null>(null);

	async function scrollToPanel(id: string) {
		await tick();
		const target = document.getElementById(id);
		if (!target) return;
		const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
		target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
		target.querySelector<HTMLElement>('input, button, a[href]')?.focus({ preventScroll: true });
	}

	// On arrival, and when a search result links here again while the page is open.
	afterNavigate(() => {
		const hash = location.hash.slice(1);
		action = isCoffeecAppSection(hash) ? hash : null;
	});

	$effect(() => {
		const current = action;
		if (!current || !account.data || !dispenser || !tagPanel) return;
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
		subtitle={m.coffeecapp_subtitle()}
		back={{ href: shellHref('services'), label: m.shell_services() }}
	/>

	{#if account.error && account.data === undefined}
		<ErrorState
			message={m.coffeecapp_load_failed()}
			onretry={() => account.refresh()}
			retrying={account.refreshing}
		/>
	{:else if account.data === undefined || !scope}
		<div class="layout" role="status" aria-busy="true" aria-label={m.coffeecapp_loading()}>
			<div class="column">
				<Skeleton height="13rem" />
				<Skeleton height="18rem" />
			</div>
			<div class="column">
				<Skeleton height="16rem" />
			</div>
		</div>
	{:else if account.data === null}
		<SignInPanel {scope} />
	{:else}
		{@const { info, tagUid } = account.data}
		<!-- Another account's CoffeecApp is another page: nothing typed or open carries over. -->
		{#key scope.account.id}
			<div class="layout">
				<div class="column">
					<WalletPanel
						wallet={info.wallet}
						{locale}
						refreshing={account.refreshing}
						onrefresh={() => account.refresh()}
						ondispenser={() => void dispenser?.show()}
						ontopup={() => void scrollToPanel('top-up')}
					/>
					<TopUpPanel {scope} {info} {locale} />
					<TagPanel bind:this={tagPanel} {scope} {tagUid} />
				</div>
				<aside class="column">
					<AccountPanel {scope} {info} {locale} />
					<CardsPanel {scope} cards={info.ccards} />
				</aside>
			</div>
			<DispenserDialog
				bind:this={dispenser}
				{scope}
				{locale}
				lowBalance={isBelowDispenserMinimum(info.wallet)}
				ontopup={() => void scrollToPanel('top-up')}
			/>
		{/key}
	{/if}
</Page>

<style>
	.layout {
		display: grid;
		gap: var(--sp-4);
		align-items: start;
	}

	@media (min-width: 960px) {
		.layout {
			grid-template-columns: minmax(0, 1fr) minmax(300px, 380px);
		}
	}

	.column {
		display: grid;
		gap: var(--sp-4);
		min-inline-size: 0;
	}
</style>
