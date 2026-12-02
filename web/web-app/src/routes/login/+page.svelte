<script lang="ts">
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { session } from '#lib/data/session.svelte.ts';
	import OnboardingFlow from '#lib/features/auth/components/OnboardingFlow.svelte';
	import { m } from '#lib/paraglide/messages.js';

	/*
	 * Read once: completing onboarding signs someone in before the page leaves, and the flow must
	 * not switch into "add_account" under the handoff transition.
	 */
	const adding = session.current !== undefined;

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
