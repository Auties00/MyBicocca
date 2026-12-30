<!--
	The library's account beside a page's title: whose it is, the way out, and the cancelling of a booking
	made by email, whose link needs no account. Signed out, that is all there is to offer.
-->
<script lang="ts">
	import IconCalendarSlash from '~icons/ph/calendar-slash';
	import IconSignOut from '~icons/ph/sign-out';
	import IconUser from '~icons/ph/user-circle';
	import { page } from '$app/state';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { pageLeaver } from '#lib/ui/leavePage.ts';
	import Menu from '#lib/ui/Menu.svelte';
	import { libraryLinks, type LibraryLink } from '../account.svelte.ts';
	import { cancelHref, homeHref } from '../links.ts';

	interface Props {
		link: LibraryLink | undefined;
	}

	let { link }: Props = $props();

	let leaving = $state(false);
	const leave = pageLeaver();

	async function signOut() {
		const account = session.current?.account;
		if (!account) return;
		await libraryLinks.unlink(account);
		if (page.url.pathname !== homeHref()) await leave(homeHref());
	}
</script>

{#if link?.auth}
	<Menu
		label={m.library_account()}
		placement="bottom-end"
		items={[
			{ label: m.library_cancel_link_title(), icon: IconCalendarSlash, href: cancelHref() },
			{
				label: m.library_logout(),
				description: link.email ?? undefined,
				icon: IconSignOut,
				onselect: () => (leaving = true)
			}
		]}
	>
		{#snippet trigger(props)}
			<IconButton {...props} icon={IconUser} label={m.library_account()} variant="outline" />
		{/snippet}
	</Menu>
{:else if link !== undefined}
	<Button variant="ghost" icon={IconCalendarSlash} href={cancelHref()}>
		{m.library_cancel_link_title()}
	</Button>
{/if}

<ConfirmDialog
	bind:open={leaving}
	title={m.library_logout_confirmation()}
	message={m.library_logout_body()}
	confirmLabel={m.library_logout()}
	cancelLabel={m.ui_cancel()}
	onconfirm={signOut}
/>
