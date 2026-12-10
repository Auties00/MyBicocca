<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { session } from '#lib/data/session.svelte.ts';
	import OnboardingFlow from '#lib/features/auth/components/OnboardingFlow.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	/*
	 * Read once: completing onboarding signs someone in before the page leaves, and the flow must
	 * not switch into "add_account" under the handoff transition. The demo's tour is a first launch.
	 */
	const adding = session.current !== undefined && !untrack(() => data.tour);

	let cameFromApp = $state(false);
	afterNavigate((navigation) => {
		cameFromApp =
			navigation.type !== 'enter' &&
			navigation.from?.url.pathname.startsWith(resolve('login')) === false;
	});

	function closeAddAccount() {
		if (cameFromApp) {
			history.back();
		} else {
			void goto(resolve('calendar'), { replace: true });
		}
	}
</script>

<svelte:head>
	<title>{adding ? m.auth_add_title() : m.onboarding_welcome_cta()} · {m.app_name()}</title>
</svelte:head>

<OnboardingFlow
	mode={adding ? 'add_account' : 'first_launch'}
	onclose={adding ? closeAddAccount : undefined}
/>
