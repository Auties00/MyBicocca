<script lang="ts">
	import type { Career } from '#lib/data/account.ts';
	import { CAREER_PARAM, careerInView, viewScope } from '#lib/data/careerInView.svelte.ts';
	import { careerParam } from '#lib/data/careers.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import CareerTabs from '#lib/features/careers/CareerTabs.svelte';
	import ReloadButton from '#lib/features/services/components/ReloadButton.svelte';
	import { lastOpen } from '#lib/ui/lastOpen.svelte.ts';
	import { expanded } from '#lib/ui/media.ts';
	import Overlay from '#lib/ui/Overlay.svelte';
	import { profilePane } from '../pane.svelte.ts';
	import { profileRoute, profileSubtitle, profileTitle } from '../profileView.ts';
	import LibrettoReload from './LibrettoReload.svelte';
	import ProfileBody from './ProfileBody.svelte';

	/* From 600 px the Profile is this pane over the page; below, a page of its own. */
	const scope = $derived(viewScope());
	const several = $derived((scope?.account.careers.length ?? 0) > 1);
	/* Closing it leaves its address at once: the page it showed stays until it has slid out. */
	const shown = lastOpen(
		() => profilePane.open,
		() => ({ url: profilePane.url, inner: profilePane.inner })
	);
	const url = $derived(shown.current.url);
	const route = $derived(profileRoute(url));

	/* Another career in the pane is another career in view: Servizi follows. */
	function pick(career: Career) {
		const account = session.active;
		if (!account) return;
		careerInView.set(account.id, career.id);
		const next = new URL(url);
		next.searchParams.set(CAREER_PARAM, careerParam(career, account.careers));
		profilePane.show(next);
	}
</script>

{#snippet careerHeader()}
	{#if scope}
		<CareerTabs career={scope.career} onselect={pick} />
	{/if}
{/snippet}

<!-- This pane is there on every page: closed it reads nothing, and keeps the button until it has slid out. -->
{#snippet reload()}
	{#if profilePane.open}
		<LibrettoReload />
	{:else}
		<ReloadButton onrefresh={() => {}} refreshing={false} />
	{/if}
{/snippet}

<Overlay
	open={profilePane.open}
	title={profileTitle(route)}
	subtitle={profileSubtitle(scope)}
	subheader={scope && route.name === 'home' && several ? careerHeader : undefined}
	actions={reload}
	wide="side"
	size={expanded.current ? 'lg' : 'md'}
	onlyWhileShown
	onback={shown.current.inner ? () => profilePane.back() : undefined}
	onclose={() => profilePane.close()}
>
	<ProfileBody {url} docked />
</Overlay>
