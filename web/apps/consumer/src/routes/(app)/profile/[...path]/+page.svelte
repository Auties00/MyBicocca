<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Career } from '#lib/data/account.ts';
	import { CAREER_PARAM, careerInView, viewScope } from '#lib/data/careerInView.svelte.ts';
	import { careerParam } from '#lib/data/careers.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import CareerTabs from '#lib/features/careers/CareerTabs.svelte';
	import { Libretto } from '#lib/features/profile/libretto.svelte.ts';
	import LibrettoReload from '#lib/features/profile/components/LibrettoReload.svelte';
	import ProfileBody from '#lib/features/profile/components/ProfileBody.svelte';
	import { PROFILE_PARAM, profileIsPage, profilePane } from '#lib/features/profile/pane.svelte.ts';
	import {
		profileRoute,
		profileSubtitle,
		profileTitle
	} from '#lib/features/profile/profileView.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';

	/*
	 * On phones and beside the full sidebar the Profile is a page, each of its pages (the libretto, a
	 * course, the simulator) one of its own. Beside the rail it is a pane over the page instead: an
	 * address of it loaded there, or a window resized into it, opens the pane over the calendar.
	 */
	$effect(() => {
		if (profileIsPage()) return;
		const params = new URLSearchParams({
			[PROFILE_PARAM]: `${page.url.pathname}${page.url.search}`
		});
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the calendar, resolved, carrying the Profile's address
		void goto(`${resolve('calendar')}?${params}`, { replace: true });
	});

	const scope = $derived(viewScope());
	const several = $derived((scope?.account.careers.length ?? 0) > 1);
	const url = $derived(new URL(page.url.href));
	const route = $derived(profileRoute(url));
	/* Every page of the Profile reads the record book: reloading any of them reloads it. */
	const libretto = new Libretto();

	/* Another career here is another career in view: Servizi follows. */
	function pick(career: Career) {
		const account = session.active;
		if (!account) return;
		careerInView.set(account.id, career.id);
		const next = new URL(url);
		next.searchParams.set(CAREER_PARAM, careerParam(career, account.careers));
		profilePane.show(next);
	}
</script>

<!-- A course names the page itself (CourseDetail); beside the rail the calendar's title stays. -->
<svelte:head>
	{#if profileIsPage() && route.name !== 'course'}
		<title>{profileTitle(route)} · {m.app_name()}</title>
	{/if}
</svelte:head>

{#snippet reload()}
	<LibrettoReload />
{/snippet}

{#if profileIsPage()}
	<PullToRefresh onrefresh={libretto.refresh} refreshing={libretto.refreshing}>
		<Page width="dashboard">
			<!-- A course draws its own header, with Back to the libretto. -->
			{#if route.name !== 'course'}
				<PageHeader
					title={profileTitle(route)}
					subtitle={profileSubtitle(scope)}
					back={route.name === 'home'
						? undefined
						: { href: resolve('profile'), label: m.profile_title() }}
					actions={reload}
					iconActions
				/>
				{#if route.name === 'home' && scope && several}
					<CareerTabs career={scope.career} onselect={pick} />
				{/if}
			{/if}
			<ProfileBody {url} docked={false} />
		</Page>
	</PullToRefresh>
{/if}
