<!--
	Topping up the wallet: an amount, then a saved card or an external method. A card top-up the
	bank wants to check (3-D Secure) waits for it: the student opens the bank's page, completes the
	check there, then confirms here; until then nothing is credited.
-->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconCreditCard from '~icons/ph/credit-card';
	import IconShieldCheck from '~icons/ph/shield-check';
	import type { CoffeecAppPaymentSystem, CoffeecAppUserInfo } from '@mybicocca/data-api/coffeecapp';
	import type { SessionScope } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { showWarning } from '#lib/ui/showWarning.ts';
	import { paymentSystems } from '../api.ts';
	import { invalidateAccount } from '../session.ts';
	import { onReturn } from '../externalTab.ts';
	import {
		MILLI_EUROS_PER_EURO,
		TOP_UP_AMOUNTS,
		TOP_UP_MAX_EUROS,
		TOP_UP_MIN_EUROS,
		cardShortLabel,
		checkoutHref,
		formatMilliEuros,
		formatWholeEuros,
		parseTopUpEuros,
		topUpWalletId
	} from '../model.ts';
	import { topUpOf } from '../topUp.svelte.ts';
	import Panel from './Panel.svelte';

	interface Props {
		scope: SessionScope;
		/** The CoffeecApp account's id. */
		uid: string;
		info: CoffeecAppUserInfo;
		locale: string;
		/**
		 * The link has ended, or a part has the page to itself: the panel waits out of sight, with a
		 * top-up the bank still checks.
		 */
		ended: boolean;
	}

	let { scope, uid, info, locale, ended }: Props = $props();

	/** A preset amount, in whole euros, or one typed in. */
	type Choice = `${(typeof TOP_UP_AMOUNTS)[number]}` | 'other';
	const OTHER = 'other' satisfies Choice;
	const CHOICES = TOP_UP_AMOUNTS.map((euros) => `${euros}` as const);

	// The page re-creates this panel per account, so the top-up's account never changes.
	// svelte-ignore state_referenced_locally
	const topUp = topUpOf(scope);
	const pending = $derived(topUp.pending);

	const confirmId = $props.id();
	let choice = $state<Choice>(CHOICES[1]);
	let custom = $state('');
	/** The external methods, with the amount they were asked for: their checkouts charge it. */
	let methods = $state.raw<{ amount: number; list: CoffeecAppPaymentSystem[] } | null>(null);
	/** Lists already fetched, by amount: going back to an amount shows its methods at once. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a cache: `methods` is what renders
	const methodsByAmount = new Map<number, CoffeecAppPaymentSystem[]>();
	let cancelReturn: (() => void) | null = null;
	let failureBox = $state<HTMLElement>();

	const amountMilli = $derived(
		choice === OTHER ? parseTopUpEuros(custom) : Number(choice) * MILLI_EUROS_PER_EURO
	);
	const walletId = $derived(topUpWalletId(info.wallet));
	/** Only methods asked for this very amount are offered: an older list would charge another. */
	const currentMethods = $derived(
		methods !== null && methods.amount === amountMilli ? methods.list : null
	);
	const bankHref = $derived(pending ? checkoutHref(pending.url) : undefined);
	const euros = (milli: number) => formatMilliEuros(milli, locale);

	// The external methods depend on the amount, so they are asked again once a typed one settles.
	$effect(() => {
		const milli = amountMilli;
		if (milli === null || ended) return;
		const known = methodsByAmount.get(milli);
		if (known) {
			methods = { amount: milli, list: known };
			return;
		}
		let cancelled = false;
		const timer = setTimeout(
			() => {
				paymentSystems(scope, locale, milli).then(
					(list) => {
						methodsByAmount.set(milli, list);
						if (!cancelled) methods = { amount: milli, list };
					},
					// None offered this time; the amount is asked again when chosen again.
					() => {
						if (!cancelled) methods = { amount: milli, list: [] };
					}
				);
			},
			choice === OTHER ? 400 : 0
		);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	});

	// Out of sight, it shows nothing: what becomes of a payment is told in a toast then.
	// Of the id alone: the account read again, as after an unclear payment, must not take its message away.
	const account = $derived(uid);
	$effect(() => {
		const shown = account;
		return ended ? undefined : untrack(() => topUp.show(scope, shown));
	});
	$effect(() => () => cancelReturn?.());

	/** That one may have been paid, first: another only once the student has closed it. */
	async function saysUnclear(): Promise<boolean> {
		if (!topUp.unclear) return false;
		await tick();
		showWarning(failureBox);
		return true;
	}

	async function payWithCard(cardId: string) {
		if (!walletId || amountMilli === null || (await saysUnclear())) return;
		await topUp.pay(scope, { uid, cardId, walletId, amount: amountMilli, locale });
		await saysUnclear();
	}

	/**
	 * Coming back from the bank only focuses the confirm button: a glance back mid-check must not
	 * confirm a payment the bank hasn't approved yet.
	 */
	function openedBank() {
		cancelReturn?.();
		cancelReturn = onReturn(() => document.getElementById(confirmId)?.focus());
	}

	async function confirmPending() {
		await topUp.confirm(scope, locale);
		if (!topUp.pending) cancelReturn?.();
	}

	function abandonPending() {
		topUp.abandon(scope);
		cancelReturn?.();
		cancelReturn = null;
	}

	function openedMethod(event: MouseEvent) {
		if (topUp.unclear) {
			event.preventDefault();
			void saysUnclear();
			return;
		}
		cancelReturn?.();
		cancelReturn = onReturn(() => invalidateAccount(scope));
	}
</script>

<Panel id="top-up" title={m.coffeecapp_top_up()}>
	{#if pending}
		<Banner
			tone="info"
			icon={IconShieldCheck}
			title={m.coffeecapp_top_up_3ds_title()}
			role="status"
		>
			{m.coffeecapp_top_up_3ds_body({ amount: euros(pending.amount) })}
			{#snippet actions()}
				<Button variant="ghost" size="sm" disabled={topUp.confirming} onclick={abandonPending}
					>{m.coffeecapp_cancel()}</Button
				>
				<Button
					variant="tonal"
					size="sm"
					href={bankHref}
					trailingIcon={IconArrowSquareOut}
					onclick={openedBank}>{m.coffeecapp_top_up_3ds_open()}</Button
				>
				<Button
					id={confirmId}
					variant="solid"
					size="sm"
					loading={topUp.confirming}
					onclick={confirmPending}>{m.coffeecapp_top_up_3ds_done()}</Button
				>
			{/snippet}
		</Banner>
	{/if}
	{#if topUp.failure}
		<div bind:this={failureBox}>
			<Banner
				tone="danger"
				role="alert"
				message={topUp.failure}
				ondismiss={() => topUp.dismiss(scope)}
			/>
		</div>
	{/if}

	<SegmentedControl
		label={m.coffeecapp_amount()}
		full
		options={[
			...CHOICES.map((value) => ({
				value,
				label: formatWholeEuros(Number(value), locale)
			})),
			{ value: OTHER, label: m.coffeecapp_amount_other() }
		]}
		bind:value={choice}
	/>
	{#if choice === OTHER}
		<TextField
			label={m.coffeecapp_amount_custom()}
			inputmode="decimal"
			placeholder="15"
			bind:value={custom}
			error={custom && amountMilli === null
				? m.coffeecapp_amount_range({
						min: formatWholeEuros(TOP_UP_MIN_EUROS, locale),
						max: formatWholeEuros(TOP_UP_MAX_EUROS, locale)
					})
				: undefined}
		>
			{#snippet trailing()}€{/snippet}
		</TextField>
	{/if}

	{#if info.ccards.length > 0}
		<div class="pay-cards">
			{#each info.ccards as card, index (card.id ?? index)}
				{#if card.id}
					{@const id = card.id}
					<Button
						variant={index === 0 ? 'solid' : 'tonal'}
						icon={IconCreditCard}
						full
						loading={topUp.cardId === id}
						disabled={topUp.out || !!pending || !walletId || amountMilli === null}
						onclick={() => payWithCard(id)}
						>{amountMilli === null
							? m.coffeecapp_pay_with_card({ card: cardShortLabel(card) })
							: m.coffeecapp_pay_amount_with_card({
									amount: euros(amountMilli),
									card: cardShortLabel(card)
								})}</Button
					>
				{/if}
			{/each}
		</div>
	{/if}

	<div class="methods">
		<h3>{m.coffeecapp_other_methods()}</h3>
		<p>{m.coffeecapp_other_methods_body()}</p>
		{#if amountMilli === null}
			<p>{m.coffeecapp_amount_pick()}</p>
		{:else if currentMethods === null}
			<!-- As tall as the buttons that take their place: 44 px on touch, 36 with a mouse. -->
			<div class="method-grid" aria-busy="true">
				<Skeleton height="var(--control-h)" />
				<Skeleton height="var(--control-h)" />
			</div>
		{:else if currentMethods.length > 0}
			<div class="method-grid">
				{#each currentMethods as method, index (method.id ?? index)}
					<Button
						variant="outline"
						href={checkoutHref(method.uri)}
						trailingIcon={IconArrowSquareOut}
						onclick={openedMethod}>{method.displayName ?? method.id}</Button
					>
				{/each}
			</div>
		{:else}
			<p>{m.coffeecapp_no_methods()}</p>
		{/if}
	</div>
</Panel>

<style>
	h3,
	p {
		margin: 0;
	}

	h3 {
		font: var(--type-ui-strong);
	}

	p {
		color: var(--text-muted);
	}

	.pay-cards,
	.method-grid {
		display: grid;
		gap: var(--sp-2);
	}

	.method-grid {
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 10rem), 1fr));
	}

	.methods {
		display: grid;
		gap: var(--sp-2);
		padding-block-start: var(--sp-3);
		border-block-start: 1px solid var(--hairline);
	}
</style>
