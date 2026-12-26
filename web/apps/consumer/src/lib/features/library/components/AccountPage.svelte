<script lang="ts">
	import IconEnvelope from '~icons/ph/envelope-simple-open-duotone';
	import IconSignOut from '~icons/ph/sign-out';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Card from '#lib/ui/Card.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { pageLeaver } from '#lib/ui/leavePage.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import { libraryLinks } from '../account.svelte.ts';
	import { accountHref, homeHref, loginHref } from '../links.ts';
	import LinkUnanswered from './LinkUnanswered.svelte';

	const link = $derived(session.current && libraryLinks.of(session.current.account));
	/* "m.rossi99" is M R. */
	const initialsFrom = $derived((link?.email ?? '').split('@')[0].replace(/[^\p{L}]+/gu, ' '));

	let leaving = $state(false);
	const leave = pageLeaver();

	async function signOut() {
		const account = session.current?.account;
		if (!account) return;
		await libraryLinks.unlink(account);
		await leave(homeHref());
	}
</script>

<svelte:head>
	<title>{m.library_account()} · {m.library_title()} · {m.app_name()}</title>
</svelte:head>

<Page width="reading">
	<PageHeader
		title={m.library_account()}
		subtitle={m.library_title()}
		back={{ href: homeHref(), label: m.library_title() }}
	/>

	<LinkUnanswered />
	{#if link?.auth}
		<Card>
			<div class="who">
				<Avatar name={initialsFrom} size={48} />
				<div class="text">
					<p class="label">{m.library_account_email()}</p>
					<p class="email" translate="no">{link.email}</p>
				</div>
			</div>
		</Card>
		<div class="actions">
			<Button variant="danger" icon={IconSignOut} onclick={() => (leaving = true)}>
				{m.library_logout()}
			</Button>
		</div>
	{:else if link !== undefined}
		<EmptyState
			size="page"
			icon={IconEnvelope}
			title={m.library_verify_email()}
			body={m.library_verify_email_body()}
		>
			{#snippet action()}
				<Button variant="solid" href={loginHref(accountHref())}>{m.library_sign_in()}</Button>
			{/snippet}
		</EmptyState>
	{/if}
</Page>

<ConfirmDialog
	bind:open={leaving}
	title={m.library_logout_confirmation()}
	message={m.library_logout_body()}
	confirmLabel={m.library_logout()}
	cancelLabel={m.ui_cancel()}
	tone="danger"
	onconfirm={signOut}
/>

<style>
	.who {
		display: flex;
		align-items: center;
		gap: 14px;
	}

	.text {
		display: grid;
		gap: 2px;
		min-inline-size: 0;
	}

	.label {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.email {
		font: var(--type-body-strong);
		overflow-wrap: anywhere;
	}
</style>
