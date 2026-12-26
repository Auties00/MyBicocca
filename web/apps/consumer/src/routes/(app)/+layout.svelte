<script lang="ts">
	import type { Snippet } from 'svelte';
	import { afterNavigate, beforeNavigate, goto, onNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { careerInView } from '#lib/data/careerInView.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import PdfSheet from '#lib/features/course/components/viewer/PdfSheet.svelte';
	import ReauthBar from '#lib/features/auth/components/ReauthBar.svelte';
	import ReauthPrompt from '#lib/features/auth/components/ReauthPrompt.svelte';
	import { Reauth } from '#lib/features/auth/reauth.svelte.ts';
	import ProfilePane from '#lib/features/profile/components/ProfilePane.svelte';
	import {
		isProfileUrl,
		PROFILE_PARAM,
		profileIsPage,
		profilePane
	} from '#lib/features/profile/pane.svelte.ts';
	import { useSearch } from '#lib/features/search/search.svelte.ts';
	import AppLockGate from '#lib/features/settings/components/security/AppLockGate.svelte';
	import { careerTitle } from '#lib/format/names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import AppShell from '#lib/shell/AppShell.svelte';
	import { sessionAccountModel } from '#lib/shell/sessionAccounts.ts';
	import SaveSheetHost from '#lib/ui/SaveSheetHost.svelte';
	import { saveSheet } from '#lib/ui/saveSheet.svelte.ts';
	import { toast } from '#lib/ui/toast.svelte.ts';

	interface Props {
		children: Snippet;
	}

	let { children }: Props = $props();

	const account = $derived(sessionAccountModel());

	const reauth = new Reauth();

	useSearch();
	saveSheet.belongsTo(() => session.activeId);

	/*
	 * Keyed on the account, not on session.current: signing the same account in again reopens its
	 * clients, and the shell, the page and what was typed on it must stay through that.
	 */
	const ready = $derived(session.active !== undefined);

	// Signing out here or in another tab leaves the signed-in pages.
	$effect(() => {
		if (session.loaded && session.active === undefined)
			void goto(resolve('login'), { replace: true });
	});

	/*
	 * A link naming a career (`?carriera=`) puts it in view for Servizi and the Profile, before
	 * its page shows; closing the Profile keeps the career it ended on.
	 */
	careerInView.follow(page.url);
	onNavigate(({ to }) => {
		const kept = profilePane.takeKept();
		if (kept) careerInView.set(kept.accountId, kept.careerId);
		else if (to) careerInView.follow(to.url);
	});

	afterNavigate(({ to }) => {
		if (!to) return;
		// An address of the Profile loaded directly lands here, to open the pane over the calendar.
		const profile = to.url.searchParams.get(PROFILE_PARAM);
		if (profile !== null) {
			const clean = new URL(to.url);
			clean.searchParams.delete(PROFILE_PARAM);
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- the address just landed on
			void goto(`${clean.pathname}${clean.search}`, { replace: true }).then(() =>
				profilePane.show(profile)
			);
		}
	});

	// Beside the rail links to the Profile open its pane over the page, or move inside the open pane; elsewhere they open its page.
	beforeNavigate((navigation) => {
		const { to, type } = navigation;
		if (navigation.shallow || !to || (type !== 'link' && type !== 'goto')) return;
		if (!isProfileUrl(to.url) || profileIsPage()) return;
		navigation.cancel();
		profilePane.show(to.url);
	});

	// Account events (a sign-in that ended, career changes) surface once as toasts. The active account's
	// sign-in is ReauthPrompt's to ask for, in place, even where it became the active one meanwhile.
	$effect(() => {
		for (const event of session.events) {
			const name = session.accounts.find((a) => a.id === event.accountId)?.displayName ?? '';
			if (event.type === 'reauth_required') {
				if (event.accountId !== session.activeId) {
					toast.show({
						message: m.shell_reauth_required({ name }),
						tone: 'warning',
						duration: 0,
						afterLock: 'same-account'
					});
				}
			} else if (event.type === 'new_career') {
				toast.info(m.shell_new_career({ name: careerTitle(event.career) }));
			} else {
				toast.info(m.shell_career_ended({ name: careerTitle(event.career) }));
			}
			session.dismissEvent(event);
		}
	});
</script>

{#if account && ready}
	{#snippet reauthBar()}<ReauthBar {reauth} />{/snippet}
	<AppShell {account} notice={reauth.postponed ? reauthBar : undefined}>
		{@render children()}
	</AppShell>
	<ProfilePane />
	<PdfSheet />
	<ReauthPrompt {reauth} />
	<SaveSheetHost />
	<AppLockGate />
{/if}
