<!--
	Saved cards. Adding one happens on the card provider's form, in a tab of its own; coming back,
	the list is read again and a new card is announced once it shows up in it. Where no tab opens, a link
	to the form is shown instead.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconCreditCard from '~icons/ph/credit-card';
	import IconPlus from '~icons/ph/plus';
	import IconTrash from '~icons/ph/trash';
	import type { CoffeecAppCreditCard } from '@mybicocca/data-api/coffeecapp';
	import type { SessionScope } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { reducedMotion } from '#lib/ui/media.ts';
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
		/** The link has ended: the cards stand, with nothing to do with them. */
		ended: boolean;
		/** It has the page to itself, whose title names it. */
		alone?: boolean;
	}

	let { scope, cards, ended, alone = false }: Props = $props();

	const reasonId = $props.id();

	let adding = $state(false);
	let failure = $state('');
	/** The provider's form, when no tab opened for it. */
	let form = $state<ReturnType<typeof checkoutHref>>();
	/** Nothing else was taken up while the form's address was asked for: its link may take the focus. */
	let stayed = $state(false);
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

	/*
	 * As after a payment (InvoiceActions.svelte): on a phone the link can stand under the tab bar, and
	 * adding a card would seem to have done nothing.
	 */
	const showWayOn: Attachment<HTMLElement> = (link) =>
		untrack(() => {
			link.focus({ preventScroll: true });
			link.scrollIntoView({
				block: 'center',
				behavior: reducedMotion.current ? 'instant' : 'smooth'
			});
		});

	/** The form is about to open: coming back from it, the cards are read again. */
	function openedForm() {
		const before = new Set(cards.map((card) => card.id));
		cancelReturn?.();
		cancelReturn = onReturn(() => {
			form = undefined;
			cardsBefore = before;
			invalidateAccount(scope);
		});
	}

	async function addCard() {
		if (adding) return;
		const tab = openPendingTab();
		adding = true;
		failure = '';
		form = undefined;
		try {
			const href = checkoutHref(await addCardFormUrl(scope));
			if (!href) throw new Error('No card form');
			if (tab.go(href)) openedForm();
			else {
				/* Safari gives a pressed button no focus: the body has it. */
				const at = document.activeElement ?? document.body;
				stayed = at === document.body || at.closest('#cards') !== null;
				form = href;
			}
		} catch (error) {
			tab.close();
			failure = describeError(error);
		} finally {
			adding = false;
		}
	}
</script>

{#snippet add()}
	<Button variant="tonal" icon={IconPlus} loading={adding} onclick={addCard}
		>{m.coffeecapp_add_card()}</Button
	>
{/snippet}

<Panel id="cards" title={m.coffeecapp_cards()} {alone}>
	{#snippet actions()}
		{#if !ended && cards.length > 0}
			<IconButton
				icon={IconPlus}
				label={m.coffeecapp_add_card()}
				loading={adding}
				onclick={addCard}
			/>
		{/if}
	{/snippet}
	{#if failure}
		<Banner tone="danger" role="alert" message={failure} ondismiss={() => (failure = '')} />
	{/if}
	{#if form}
		<!-- Read out as the link takes the focus, with its reason; else as it appears. -->
		<Banner
			tone="info"
			role={stayed ? undefined : 'status'}
			title={m.coffeecapp_add_card()}
			ondismiss={() => (form = undefined)}
		>
			<span id={reasonId}>{m.payments_pay_blocked()}</span>
			{#snippet actions()}
				<Button
					variant="solid"
					size="sm"
					href={form}
					trailingIcon={IconArrowSquareOut}
					aria-describedby={reasonId}
					onclick={openedForm}
					{@attach stayed && showWayOn}>{m.common_continue()}</Button
				>
			{/snippet}
		</Banner>
	{/if}
	{#if cards.length === 0}
		<EmptyState
			size="panel"
			icon={IconCreditCard}
			title={m.coffeecapp_no_cards()}
			action={ended ? undefined : add}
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
					{#if !ended}
						<IconButton
							icon={IconTrash}
							label={m.coffeecapp_remove_card_named({ card: cardLabel(card) })}
							onclick={() => {
								cardToRemove = card;
								confirmOpen = true;
							}}
						/>
					{/if}
				</li>
			{/each}
		</ul>
		{#if alone && !ended}{@render add()}{/if}
	{/if}
</Panel>

<ConfirmDialog
	open={confirmOpen}
	title={m.coffeecapp_remove_card_title()}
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
