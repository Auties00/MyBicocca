<!-- The balance, its pockets, and the way to a dispenser; warns when the balance can't pay one. -->
<script lang="ts">
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconQrCode from '~icons/ph/qr-code';
	import type { CoffeecAppWallet } from '@mybicocca/data-api/coffeecapp';
	import { formatRelative } from '#lib/format/dates.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import StatusChip from '#lib/ui/StatusChip.svelte';
	import { formatMilliEuros, isBelowDispenserMinimum } from '../model.ts';
	import Panel from './Panel.svelte';

	interface Props {
		wallet: CoffeecAppWallet | null;
		/** The link has ended: the balance of `updatedAt` stands, with nothing to do with it. */
		ended: boolean;
		updatedAt: number | undefined;
		locale: string;
		refreshing: boolean;
		onrefresh: () => void;
		ondispenser: () => void;
		ontopup: () => void;
	}

	let { wallet, ended, updatedAt, locale, refreshing, onrefresh, ondispenser, ontopup }: Props =
		$props();

	const euros = (milli: number) => formatMilliEuros(milli, locale);
	const low = $derived(isBelowDispenserMinimum(wallet));
</script>

<Panel id="balance" title={m.coffeecapp_balance()} eyebrow hero>
	{#snippet actions()}
		{#if !ended}
			<IconButton
				icon={IconArrowClockwise}
				label={m.coffeecapp_refresh()}
				loading={refreshing}
				onclick={onrefresh}
			/>
		{/if}
	{/snippet}
	<p class="balance">{euros(wallet?.totalBalance ?? 0)}</p>
	{#if ended && updatedAt}
		<p class="updated">{m.ui_updated_ago({ time: formatRelative(new Date(updatedAt)) })}</p>
	{/if}
	{#if (wallet?.subWallets.length ?? 0) > 1}
		<ul class="sub-wallets" aria-label={m.coffeecapp_wallets()}>
			{#each wallet?.subWallets ?? [] as sub, index (sub.id ?? index)}
				<li>
					<span>{sub.displayName ?? sub.type ?? m.coffeecapp_wallets()}</span>
					{#if sub.isPrivate}
						<StatusChip status="neutral" size="sm" label={m.coffeecapp_wallet_private()} />
					{/if}
					<span class="amount">{euros(sub.balance)}</span>
				</li>
			{/each}
		</ul>
	{/if}
	{#if low && !ended}
		<Banner tone="warning" message={m.coffeecapp_wallet_low()}>
			{#snippet actions()}
				<Button variant="tonal" size="sm" onclick={ontopup}>{m.coffeecapp_top_up()}</Button>
			{/snippet}
		</Banner>
	{/if}
	{#if !ended}
		<div class="cta">
			<Button variant="solid" icon={IconQrCode} onclick={ondispenser}
				>{m.coffeecapp_dispenser_use()}</Button
			>
			<p>{m.coffeecapp_dispenser_use_body()}</p>
		</div>
	{/if}
</Panel>

<style>
	.balance {
		margin: 0;
		font: var(--type-display-m);
		font-variant-numeric: tabular-nums;
		color: var(--text);
	}

	.updated {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.sub-wallets {
		display: grid;
		gap: var(--sp-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.sub-wallets li {
		display: flex;
		align-items: center;
		gap: var(--sp-2);
		color: var(--text-muted);
	}

	.sub-wallets .amount {
		margin-inline-start: auto;
		color: var(--text);
		font-variant-numeric: tabular-nums;
	}

	.cta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--sp-2) var(--sp-3);
		padding-block-start: var(--sp-3);
		border-block-start: 1px solid var(--hairline);
	}

	.cta p {
		flex: 1 1 200px;
		margin: 0;
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
