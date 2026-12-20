<!--
	Saved cards. Adding one happens on the card provider's form, in a tab of its own; coming back,
	the list is read again and a new card is announced once it shows up in it.
-->
<script lang="ts">
	import IconCreditCard from '~icons/ph/credit-card';
	import IconPlus from '~icons/ph/plus';
	import IconTrash from '~icons/ph/trash';
	import type { CoffeecAppCreditCard } from '@mybicocca/data-api/coffeecapp';
	import type { SessionScope } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { addCardFormUrl, removeCard } from '../api.ts';
	import { invalidateAccount } from '../session.ts';
	import { describeError } from '../errors.ts';
	import { onReturn, openPendingTab } from '../externalTab.ts';
	import { cardExpiry, cardLabel, checkoutHref } from '../model.ts';
	import Panel from './Panel.svelte';

	interface Props {
		scope: SessionScope;
		cards: readonly CoffeecAppCreditCard[];
	}

	let { scope, cards }: Props = $props();

	let adding = $state(false);
	let failure = $state('');
	/** Kept until the dialog has faded out, so its message doesn't empty on the way. */
	let cardToRemove = $state<CoffeecAppCreditCard | null>(null);
	let confirmOpen = $state(false);
	let cancelReturn: (() => void) | null = null;
	/** The cards there were before the provider's form opened, until a new one shows up. */
	let cardsBefore = $state.raw<ReadonlySet<string | null> | null>(null);

	$effect(() => () => cancelReturn?.());

	$effect(() => {
		if (cardsBefore && cards.some((card) => !cardsBefore?.has(card.id))) {
			cardsBefore = null;
			toast.success(m.coffeecapp_card_added());
		}
	});

	async function addCard() {
		if (adding) return;
		const before = new Set(cards.map((card) => card.id));
		const tab = openPendingTab();
		adding = true;
		failure = '';
		try {
			const href = checkoutHref(await addCardFormUrl(scope));
			if (!href) throw new Error('No card form');
			tab.go(href);
			cancelReturn?.();
			cancelReturn = onReturn(() => {
				cardsBefore = before;
				invalidateAccount(scope);
			});
		} catch (error) {
			tab.close();
			failure = describeError(error);
		} finally {
			adding = false;
		}
	}
</script>

<Panel id="cards" title={m.coffeecapp_cards()}>
	{#snippet actions()}
		<IconButton
			icon={IconPlus}
			label={m.coffeecapp_add_card()}
			loading={adding}
			onclick={addCard}
		/>
	{/snippet}
	{#if failure}
		<Banner tone="danger" role="alert" message={failure} ondismiss={() => (failure = '')} />
	{/if}
	{#if cards.length === 0}
		<EmptyState
			size="panel"
			icon={IconCreditCard}
			title={m.coffeecapp_no_cards()}
			body={m.coffeecapp_no_cards_body()}
		/>
	{:else}
		<ul class="cards">
			{#each cards as card, index (card.id ?? index)}
				{@const expiry = cardExpiry(card)}
				<li>
					<span class="glyph" aria-hidden="true"><IconCreditCard /></span>
					<div>
						<p class="title">{cardLabel(card)}</p>
						{#if expiry}<p>{m.coffeecapp_card_expiry({ date: expiry })}</p>{/if}
					</div>
					<IconButton
						icon={IconTrash}
						label={m.coffeecapp_remove_card_named({ card: cardLabel(card) })}
						onclick={() => {
							cardToRemove = card;
							confirmOpen = true;
						}}
					/>
				</li>
			{/each}
		</ul>
	{/if}
</Panel>

<ConfirmDialog
	open={confirmOpen}
	title={m.coffeecapp_remove_card()}
	message={cardToRemove ? m.coffeecapp_remove_card_message({ card: cardLabel(cardToRemove) }) : ''}
	confirmLabel={m.coffeecapp_remove_card()}
	tone="danger"
	errorMessage={(error) => describeError(error)}
	onconfirm={async () => {
		if (!cardToRemove?.id) return;
		await removeCard(scope, cardToRemove.id);
		confirmOpen = false;
		toast.success(m.coffeecapp_card_removed());
		invalidateAccount(scope);
	}}
	oncancel={() => (confirmOpen = false)}
	onclosed={() => (cardToRemove = null)}
/>

<style>
	p {
		margin: 0;
		color: var(--text-muted);
	}

	.cards {
		display: grid;
		gap: var(--sp-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
	}

	li > div {
		flex: 1;
		min-inline-size: 0;
	}

	.title {
		color: var(--text);
		font-weight: 600;
	}

	.glyph {
		display: inline-grid;
		flex: none;
		place-items: center;
		inline-size: 40px;
		block-size: 40px;
		border-radius: var(--r-md);
		background: var(--container);
		color: var(--on-container);
		font-size: 1.25rem;
	}
</style>
