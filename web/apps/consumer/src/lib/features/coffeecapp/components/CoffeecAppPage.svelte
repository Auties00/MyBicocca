<script lang="ts">
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconArrowSquareOut from '~icons/ph/arrow-square-out';
	import IconCoffee from '~icons/ph/coffee-duotone';
	import IconCreditCard from '~icons/ph/credit-card';
	import IconDeviceMobile from '~icons/ph/device-mobile';
	import IconKey from '~icons/ph/key';
	import IconNfc from '~icons/ph/contactless-payment';
	import IconPencil from '~icons/ph/pencil-simple';
	import IconPhone from '~icons/ph/phone';
	import IconPlus from '~icons/ph/plus';
	import IconSignOut from '~icons/ph/sign-out';
	import IconTrash from '~icons/ph/trash';
	import type {
		CoffeecAppCreditCard,
		CoffeecAppPaymentSystem
	} from '@mybicocca/data-api/coffeecapp';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { toDataError } from '#lib/data/errors.ts';
	import { invalidate, query } from '#lib/data/query.svelte.ts';
	import { accountKey } from '#lib/data/keys.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PasswordField from '#lib/ui/PasswordField.svelte';
	import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import StatusChip from '#lib/ui/StatusChip.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import {
		addCardFormUrl,
		changePassword,
		linkTag,
		paymentSystems,
		rechargeWithCard,
		removeCard,
		signInCoffeecApp,
		signOutCoffeecApp,
		unlinkTag,
		updateName
	} from '../api.ts';
	import {
		TOP_UP_AMOUNTS,
		cardExpiry,
		cardLabel,
		checkoutHref,
		formatMilliEuros,
		formatTagUid,
		formatWholeEuros,
		normalizeTagUid,
		toE164,
		topUpWalletId
	} from '../model.ts';
	import { accountOptions } from '../queries.ts';

	const scope = $derived(session.current);
	const account = query(() => (scope ? accountOptions(scope) : undefined));
	const info = $derived(account.data?.info);
	const locale = $derived(getLocale());
	const euros = (milli: number) => formatMilliEuros(milli, locale);

	let phone = $state('');
	let password = $state('');
	let signingIn = $state(false);
	let signInError = $state('');

	let notice = $state('');
	let actionError = $state('');

	let amount = $state<string>(String(TOP_UP_AMOUNTS[1]));
	const amountMilli = $derived(Number(amount) * 1000);
	let payingCardId = $state<string | null>(null);
	let methods = $state<CoffeecAppPaymentSystem[] | null>(null);
	let methodsLoading = $state(false);

	let cardToRemove = $state<CoffeecAppCreditCard | null>(null);
	let tagDialogOpen = $state(false);
	let tagInput = $state('');
	let tagError = $state('');
	let linking = $state(false);
	let unlinkOpen = $state(false);
	let nameDialogOpen = $state(false);
	let nameInput = $state('');
	let savingName = $state(false);
	let passwordDialogOpen = $state(false);
	let oldPassword = $state('');
	let newPassword = $state('');
	let savingPassword = $state(false);
	let signOutOpen = $state(false);

	const walletId = $derived(topUpWalletId(info?.wallet ?? null));
	const tag = $derived(account.data?.tags[0] ?? null);
	const displayName = $derived(
		info?.displayName ??
			([info?.firstName, info?.lastName].filter(Boolean).join(' ') || info?.username || '')
	);

	// The external methods depend on the amount, so they are asked again when it changes.
	$effect(() => {
		const current = scope;
		const milli = amountMilli;
		if (!current || !account.data) return;
		let cancelled = false;
		methodsLoading = true;
		paymentSystems(current, locale, milli)
			.then((list) => {
				if (!cancelled) methods = list.filter((method) => checkoutHref(method.uri));
			})
			.catch(() => {
				if (!cancelled) methods = [];
			})
			.finally(() => {
				if (!cancelled) methodsLoading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	function describe(error: unknown): string {
		const data = toDataError(error);
		return data.kind === 'unknown' ? m.coffeecapp_action_failed() : errorMessage(data);
	}

	function refresh() {
		if (scope) invalidate(accountKey(scope.account, 'coffeecapp'));
	}

	async function signIn(event: SubmitEvent) {
		event.preventDefault();
		if (!scope || signingIn) return;
		signingIn = true;
		signInError = '';
		try {
			await signInCoffeecApp(scope, toE164(phone), password);
			password = '';
		} catch (error) {
			const data = toDataError(error);
			signInError =
				data.kind === 'auth' || data.kind === 'rejected' || data.kind === 'forbidden'
					? m.coffeecapp_sign_in_failed()
					: describe(error);
		} finally {
			signingIn = false;
		}
	}

	async function payWithCard(card: CoffeecAppCreditCard) {
		if (!scope || !walletId || !card.id) return;
		payingCardId = card.id;
		actionError = '';
		notice = '';
		try {
			const challenge = await rechargeWithCard(scope, card, walletId, amountMilli);
			const challengeHref = checkoutHref(challenge);
			if (challengeHref) {
				window.open(challengeHref, '_blank', 'noopener');
				notice = m.coffeecapp_top_up_3ds();
			} else {
				notice = m.coffeecapp_top_up_done({ amount: euros(amountMilli) });
				refresh();
			}
		} catch {
			actionError = m.coffeecapp_top_up_failed();
		} finally {
			payingCardId = null;
		}
	}

	async function addCard() {
		if (!scope) return;
		actionError = '';
		try {
			const url = await addCardFormUrl(scope);
			const formHref = checkoutHref(url);
			if (!formHref) throw new Error('No card form');
			window.open(formHref, '_blank', 'noopener');
			notice = m.coffeecapp_add_card_opened();
		} catch (error) {
			actionError = describe(error);
		}
	}

	async function submitTag(event: SubmitEvent) {
		event.preventDefault();
		if (!scope) return;
		const uid = normalizeTagUid(tagInput);
		if (!uid) {
			tagError = m.coffeecapp_tag_uid_invalid();
			return;
		}
		linking = true;
		tagError = '';
		try {
			await linkTag(scope, uid);
			tagDialogOpen = false;
			tagInput = '';
			refresh();
		} catch (error) {
			tagError = describe(error);
		} finally {
			linking = false;
		}
	}

	async function submitName(event: SubmitEvent) {
		event.preventDefault();
		if (!scope || !nameInput.trim()) return;
		savingName = true;
		actionError = '';
		try {
			await updateName(scope, nameInput);
			nameDialogOpen = false;
			notice = m.coffeecapp_saved();
			refresh();
		} catch (error) {
			actionError = describe(error);
		} finally {
			savingName = false;
		}
	}

	async function submitPassword(event: SubmitEvent) {
		event.preventDefault();
		if (!scope || !oldPassword || !newPassword) return;
		savingPassword = true;
		actionError = '';
		try {
			await changePassword(scope, oldPassword, newPassword);
			passwordDialogOpen = false;
			oldPassword = '';
			newPassword = '';
			notice = m.coffeecapp_password_changed();
		} catch (error) {
			actionError = describe(error);
		} finally {
			savingPassword = false;
		}
	}
</script>

<Page width="dashboard">
	<PageHeader
		title={m.coffeecapp_title()}
		subtitle={m.coffeecapp_subtitle()}
		back={{ href: shellHref('services'), label: m.shell_services() }}
	/>

	{#if notice}
		<Banner tone="success" role="status" message={notice} ondismiss={() => (notice = '')} />
	{/if}
	{#if actionError}
		<Banner tone="danger" role="alert" message={actionError} ondismiss={() => (actionError = '')} />
	{/if}

	{#if account.error && account.data === undefined}
		<ErrorState
			message={m.coffeecapp_load_failed()}
			onretry={() => account.refresh()}
			retrying={account.refreshing}
		/>
	{:else if account.data === undefined}
		<div class="layout" aria-busy="true" aria-label={m.coffeecapp_loading()}>
			<div class="main-column">
				<section class="panel wallet-hero">
					<Skeleton variant="text" width="6rem" />
					<Skeleton height="3rem" width="12rem" />
					<Skeleton variant="text" lines={2} />
				</section>
				<section class="panel"><Skeleton height="9rem" /></section>
			</div>
			<aside class="side-column">
				<section class="panel"><Skeleton variant="text" lines={3} /></section>
			</aside>
		</div>
	{:else if account.data === null}
		<div class="signed-out">
			<section class="panel sign-in-card">
				<span class="hero-glyph" aria-hidden="true"><IconCoffee /></span>
				<div class="sign-in-copy">
					<h2>{m.coffeecapp_sign_in_title()}</h2>
					<p>{m.coffeecapp_sign_in_body()}</p>
				</div>
				{#if signInError}<Banner tone="danger" role="alert" message={signInError} />{/if}
				<form onsubmit={signIn}>
					<TextField
						label={m.coffeecapp_phone()}
						description={m.coffeecapp_phone_hint()}
						icon={IconPhone}
						type="tel"
						inputmode="tel"
						placeholder={m.coffeecapp_phone_placeholder()}
						autocomplete="tel"
						bind:value={phone}
						required
					/>
					<PasswordField
						label={m.coffeecapp_password()}
						bind:value={password}
						autocomplete="current-password"
						required
					/>
					<Button variant="solid" type="submit" full loading={signingIn}>
						{signingIn ? m.coffeecapp_signing_in() : m.coffeecapp_sign_in()}
					</Button>
				</form>
				{#if __DEMO__}<p class="muted">{m.coffeecapp_demo_sign_in_hint()}</p>{/if}
			</section>
			<Banner
				tone="neutral"
				icon={IconDeviceMobile}
				title={m.coffeecapp_app_only_title()}
				message={m.coffeecapp_app_only_signup()}
			/>
		</div>
	{:else}
		{@const data = account.data}
		<div class="layout">
			<div class="main-column">
				<section class="panel wallet-hero">
					<div class="panel-heading">
						<p class="eyebrow">{m.coffeecapp_balance()}</p>
						<IconButton
							icon={IconArrowClockwise}
							label={m.coffeecapp_refresh()}
							loading={account.refreshing}
							onclick={() => account.refresh()}
						/>
					</div>
					<p class="balance">{euros(data.info.wallet?.totalBalance ?? 0)}</p>
					{#if (data.info.wallet?.subWallets.length ?? 0) > 1}
						<ul class="sub-wallets" aria-label={m.coffeecapp_wallets()}>
							{#each data.info.wallet?.subWallets ?? [] as sub, index (sub.id ?? index)}
								<li>
									<span>{sub.displayName ?? sub.type ?? m.coffeecapp_wallets()}</span>
									<span class="amount">{euros(sub.balance)}</span>
									{#if sub.isPrivate}<StatusChip
											status="neutral"
											size="sm"
											label={m.coffeecapp_wallet_private()}
										/>{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</section>

				<section class="panel top-up" aria-labelledby="coffeecapp-top-up">
					<div class="panel-heading">
						<div>
							<h2 id="coffeecapp-top-up">{m.coffeecapp_top_up()}</h2>
							<p>{m.coffeecapp_top_up_body()}</p>
						</div>
					</div>
					<SegmentedControl
						label={m.coffeecapp_amount()}
						full
						options={TOP_UP_AMOUNTS.map((value) => ({
							value: String(value),
							label: formatWholeEuros(value, locale)
						}))}
						bind:value={amount}
					/>
					{#if data.info.ccards.length > 0}
						<div class="pay-cards">
							{#each data.info.ccards as card, index (card.id ?? index)}
								<Button
									variant={index === 0 ? 'solid' : 'tonal'}
									icon={IconCreditCard}
									full
									loading={payingCardId === card.id}
									disabled={payingCardId !== null || !walletId}
									onclick={() => payWithCard(card)}
									>{m.coffeecapp_pay_with_card({ card: cardLabel(card) })}</Button
								>
							{/each}
						</div>
					{/if}
					<div class="methods">
						<h3>{m.coffeecapp_other_methods()}</h3>
						<p>{m.coffeecapp_other_methods_body()}</p>
						{#if methodsLoading && methods === null}
							<div class="method-grid" aria-hidden="true">
								<Skeleton height="2.75rem" />
								<Skeleton height="2.75rem" />
							</div>
						{:else if methods && methods.length > 0}
							<div class="method-grid">
								{#each methods as method, index (method.id ?? index)}
									<Button
										variant="outline"
										href={checkoutHref(method.uri)}
										trailingIcon={IconArrowSquareOut}>{method.displayName ?? method.id}</Button
									>
								{/each}
							</div>
						{:else}
							<p class="muted">{m.coffeecapp_no_methods()}</p>
						{/if}
					</div>
				</section>

				<section class="panel" aria-labelledby="coffeecapp-tag">
					<div class="panel-heading">
						<div>
							<h2 id="coffeecapp-tag">{m.coffeecapp_tag()}</h2>
						</div>
						{#if tag}
							<IconButton
								icon={IconTrash}
								label={m.coffeecapp_unlink_tag()}
								onclick={() => (unlinkOpen = true)}
							/>
						{/if}
					</div>
					{#if tag}
						<div class="tag-row">
							<span class="tag-glyph" aria-hidden="true"><IconNfc /></span>
							<div>
								<p class="row-title">{m.coffeecapp_tag_linked()}</p>
								<p class="code">{tag.uid ? formatTagUid(tag.uid) : ''}</p>
							</div>
						</div>
					{:else}
						<EmptyState
							size="panel"
							icon={IconNfc}
							title={m.coffeecapp_tag_none()}
							body={m.coffeecapp_tag_none_body()}
						>
							{#snippet action()}
								<Button variant="tonal" icon={IconPlus} onclick={() => (tagDialogOpen = true)}
									>{m.coffeecapp_link_tag()}</Button
								>
							{/snippet}
						</EmptyState>
					{/if}
				</section>

				<Banner tone="neutral" icon={IconDeviceMobile} message={m.coffeecapp_app_only_machines()} />
			</div>

			<aside class="side-column">
				<section class="panel" aria-labelledby="coffeecapp-account">
					<div class="panel-heading">
						<div>
							<p class="eyebrow" id="coffeecapp-account">{m.coffeecapp_account()}</p>
							<h2>{displayName}</h2>
						</div>
						<IconButton
							icon={IconSignOut}
							label={m.coffeecapp_sign_out()}
							onclick={() => (signOutOpen = true)}
						/>
					</div>
					<dl class="facts">
						{#if data.info.phone}
							<div>
								<dt>{m.coffeecapp_phone()}</dt>
								<dd>
									{data.info.phone}
									<StatusChip
										size="sm"
										status={data.info.phoneVerified ? 'success' : 'warning'}
										label={data.info.phoneVerified
											? m.coffeecapp_verified()
											: m.coffeecapp_not_verified()}
									/>
								</dd>
							</div>
						{/if}
						{#if data.info.email}
							<div>
								<dt>Email</dt>
								<dd>
									{data.info.email}
									<StatusChip
										size="sm"
										status={data.info.emailVerified ? 'success' : 'warning'}
										label={data.info.emailVerified
											? m.coffeecapp_verified()
											: m.coffeecapp_not_verified()}
									/>
								</dd>
							</div>
						{/if}
					</dl>
					<div class="account-actions">
						<Button
							variant="outline"
							size="sm"
							icon={IconPencil}
							onclick={() => {
								nameInput = displayName;
								nameDialogOpen = true;
							}}>{m.coffeecapp_edit_name()}</Button
						>
						<Button
							variant="outline"
							size="sm"
							icon={IconKey}
							onclick={() => (passwordDialogOpen = true)}>{m.coffeecapp_change_password()}</Button
						>
					</div>
				</section>

				<section class="panel" aria-labelledby="coffeecapp-cards">
					<div class="panel-heading">
						<h2 id="coffeecapp-cards">{m.coffeecapp_cards()}</h2>
						<IconButton icon={IconPlus} label={m.coffeecapp_add_card()} onclick={addCard} />
					</div>
					{#if data.info.ccards.length === 0}
						<EmptyState
							size="panel"
							icon={IconCreditCard}
							title={m.coffeecapp_no_cards()}
							body={m.coffeecapp_no_cards_body()}
						/>
					{:else}
						<ul class="cards">
							{#each data.info.ccards as card, index (card.id ?? index)}
								{@const expiry = cardExpiry(card)}
								<li>
									<span class="card-glyph" aria-hidden="true"><IconCreditCard /></span>
									<div>
										<p class="row-title">{cardLabel(card)}</p>
										{#if expiry}<p class="muted">
												{m.coffeecapp_card_expiry({ date: expiry })}
											</p>{/if}
									</div>
									<IconButton
										icon={IconTrash}
										label={m.coffeecapp_remove_card()}
										onclick={() => (cardToRemove = card)}
									/>
								</li>
							{/each}
						</ul>
					{/if}
				</section>
			</aside>
		</div>
	{/if}
</Page>

<Dialog
	open={tagDialogOpen}
	title={m.coffeecapp_link_tag()}
	description={m.coffeecapp_link_tag_body()}
	size="sm"
	dismissible={!linking}
	onclose={() => (tagDialogOpen = false)}
>
	<form id="coffeecapp-tag-form" onsubmit={submitTag}>
		<TextField
			label={m.coffeecapp_tag_uid()}
			data-autofocus
			icon={IconNfc}
			placeholder="04A1B2C3D4E5F6"
			autocapitalize="characters"
			spellcheck={false}
			error={tagError || undefined}
			bind:value={tagInput}
			required
		/>
	</form>
	{#snippet footer()}
		<Button variant="ghost" onclick={() => (tagDialogOpen = false)} disabled={linking}
			>{m.coffeecapp_cancel()}</Button
		>
		<Button variant="solid" type="submit" form="coffeecapp-tag-form" loading={linking}
			>{linking ? m.coffeecapp_linking() : m.coffeecapp_link_tag()}</Button
		>
	{/snippet}
</Dialog>

<Dialog
	open={nameDialogOpen}
	title={m.coffeecapp_edit_name()}
	size="sm"
	dismissible={!savingName}
	onclose={() => (nameDialogOpen = false)}
>
	<form id="coffeecapp-name-form" onsubmit={submitName}>
		<TextField
			label={m.coffeecapp_name()}
			data-autofocus
			autocomplete="name"
			bind:value={nameInput}
			required
		/>
	</form>
	{#snippet footer()}
		<Button variant="ghost" onclick={() => (nameDialogOpen = false)} disabled={savingName}
			>{m.coffeecapp_cancel()}</Button
		>
		<Button variant="solid" type="submit" form="coffeecapp-name-form" loading={savingName}
			>{m.coffeecapp_save()}</Button
		>
	{/snippet}
</Dialog>

<Dialog
	open={passwordDialogOpen}
	title={m.coffeecapp_change_password()}
	size="sm"
	dismissible={!savingPassword}
	onclose={() => (passwordDialogOpen = false)}
>
	<form id="coffeecapp-password-form" class="dialog-form" onsubmit={submitPassword}>
		<PasswordField
			label={m.coffeecapp_current_password()}
			data-autofocus
			autocomplete="current-password"
			bind:value={oldPassword}
			required
		/>
		<PasswordField
			label={m.coffeecapp_new_password()}
			autocomplete="new-password"
			bind:value={newPassword}
			required
		/>
	</form>
	{#snippet footer()}
		<Button variant="ghost" onclick={() => (passwordDialogOpen = false)} disabled={savingPassword}
			>{m.coffeecapp_cancel()}</Button
		>
		<Button variant="solid" type="submit" form="coffeecapp-password-form" loading={savingPassword}
			>{m.coffeecapp_save()}</Button
		>
	{/snippet}
</Dialog>

<ConfirmDialog
	open={cardToRemove !== null}
	title={m.coffeecapp_remove_card()}
	message={cardToRemove ? m.coffeecapp_remove_card_message({ card: cardLabel(cardToRemove) }) : ''}
	confirmLabel={m.coffeecapp_remove_card()}
	tone="danger"
	errorMessage={describe}
	onconfirm={async () => {
		if (!scope || !cardToRemove?.id) return;
		await removeCard(scope, cardToRemove.id);
		cardToRemove = null;
		refresh();
	}}
	oncancel={() => (cardToRemove = null)}
/>

<ConfirmDialog
	open={unlinkOpen}
	title={m.coffeecapp_unlink_tag()}
	message={m.coffeecapp_unlink_tag_message()}
	confirmLabel={m.coffeecapp_unlink_tag()}
	tone="danger"
	errorMessage={describe}
	onconfirm={async () => {
		if (!scope || !tag?.uid) return;
		await unlinkTag(scope, tag.uid);
		unlinkOpen = false;
		refresh();
	}}
	oncancel={() => (unlinkOpen = false)}
/>

<ConfirmDialog
	open={signOutOpen}
	title={m.coffeecapp_sign_out_title()}
	message={m.coffeecapp_sign_out_message()}
	confirmLabel={m.coffeecapp_sign_out()}
	errorMessage={describe}
	onconfirm={async () => {
		if (!scope) return;
		await signOutCoffeecApp(scope);
		signOutOpen = false;
	}}
	oncancel={() => (signOutOpen = false)}
/>

<style>
	.layout {
		display: grid;
		gap: var(--sp-4);
		align-items: start;
	}
	@media (min-width: 960px) {
		.layout {
			grid-template-columns: minmax(0, 1fr) minmax(280px, 360px);
		}
	}
	.main-column,
	.side-column {
		display: grid;
		gap: var(--sp-4);
		min-inline-size: 0;
	}
	.panel {
		display: grid;
		gap: var(--sp-3);
		min-inline-size: 0;
		padding: var(--sp-5);
		border: 1px solid var(--hairline);
		border-radius: var(--r-lg);
		background: var(--surface-raised);
	}
	.panel h2,
	.panel h3,
	.panel p {
		margin: 0;
	}
	.panel h2 {
		font: var(--type-title-s);
	}
	.panel h3 {
		font: var(--type-label-l, inherit);
		font-weight: 600;
	}
	.panel p {
		color: var(--text-muted);
	}
	.panel-heading {
		display: flex;
		align-items: start;
		justify-content: space-between;
		gap: var(--sp-3);
	}
	.panel-heading > div {
		display: grid;
		gap: var(--sp-1);
	}
	.eyebrow {
		font: var(--type-label-s, inherit);
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}
	.muted {
		color: var(--text-muted);
	}

	.wallet-hero {
		background:
			radial-gradient(120% 140% at 100% 0%, var(--accent-container) 0%, transparent 60%),
			var(--surface-raised);
	}
	.balance {
		font: var(--type-display-m, var(--type-title-l));
		font-variant-numeric: tabular-nums;
		color: var(--text) !important;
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

	.pay-cards,
	.method-grid {
		display: grid;
		gap: var(--sp-2);
	}
	.method-grid {
		grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
	}
	.methods {
		display: grid;
		gap: var(--sp-2);
		padding-block-start: var(--sp-3);
		border-block-start: 1px solid var(--hairline);
	}

	.tag-row,
	.cards li {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
	}
	.cards {
		display: grid;
		gap: var(--sp-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.cards li > div {
		flex: 1;
		min-inline-size: 0;
	}
	.tag-glyph,
	.card-glyph {
		display: inline-grid;
		place-items: center;
		inline-size: 40px;
		block-size: 40px;
		border-radius: var(--r-md);
		background: var(--accent-container);
		color: var(--accent-text);
		font-size: 1.25rem;
	}
	.row-title {
		color: var(--text) !important;
		font-weight: 600;
	}
	.code {
		font-family: var(--font-mono, monospace);
		letter-spacing: 0.04em;
	}

	.facts {
		display: grid;
		gap: var(--sp-3);
		margin: 0;
	}
	.facts dt {
		color: var(--text-muted);
		font: var(--type-label-s, inherit);
	}
	.facts dd {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--sp-2);
		margin: 0;
		overflow-wrap: anywhere;
	}
	.account-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
	}

	.signed-out {
		display: grid;
		gap: var(--sp-4);
		max-inline-size: 480px;
		margin-inline: auto;
	}
	.sign-in-card {
		gap: var(--sp-4);
		padding: var(--sp-6, var(--sp-5));
	}
	.sign-in-copy {
		display: grid;
		gap: var(--sp-2);
	}
	.sign-in-card form,
	.dialog-form {
		display: grid;
		gap: var(--sp-3);
	}
	.hero-glyph {
		display: inline-grid;
		place-items: center;
		inline-size: 56px;
		block-size: 56px;
		border-radius: var(--r-lg);
		background: var(--accent-container);
		color: var(--accent-text);
		font-size: 1.75rem;
	}
</style>
