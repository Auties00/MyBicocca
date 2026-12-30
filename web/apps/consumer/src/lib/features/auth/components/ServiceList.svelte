<script lang="ts">
	import IconBookOpen from '~icons/ph/book-open-text';
	import IconCheckCircle from '~icons/ph/check-circle-fill';
	import IconCoffee from '~icons/ph/coffee';
	import IconForkKnife from '~icons/ph/fork-knife';
	import { m } from '#lib/paraglide/messages.js';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import type { OnboardingController } from '../onboarding.svelte.ts';

	/**
	 * The canteen, the library and CoffeecApp, for the first account as for another: each row opens
	 * its sign-in, and says once it is done. None of them is needed to go on.
	 */
	let { flow }: { flow: OnboardingController } = $props();

	const services = $derived([
		{
			title: m.mensa_title(),
			body: m.onboarding_mensa_body(),
			connected: flow.mensaStatus === 'connected' && m.onboarding_mensa_connected(),
			account: flow.mensaAccount,
			icon: IconForkKnife,
			open: () => flow.openMensaModal()
		},
		{
			title: m.library_title(),
			body: m.onboarding_affluences_body(),
			connected: flow.affluencesStatus === 'connected' && m.onboarding_affluences_connected(),
			account: flow.affluencesAccount,
			icon: IconBookOpen,
			open: () => flow.openAffluencesModal()
		},
		{
			title: m.coffeecapp_title(),
			body: m.onboarding_coffeecapp_body(),
			connected: flow.coffeecAppStatus === 'connected' && m.onboarding_coffeecapp_connected(),
			account: flow.coffeecAppAccount,
			icon: IconCoffee,
			open: () => flow.openCoffeecAppModal()
		}
	]);
</script>

<ListGroup label={m.onboarding_optional_title()}>
	{#each services as service (service.title)}
		{#if service.connected}
			{#snippet done()}<span class="done"><IconCheckCircle aria-hidden="true" /></span>{/snippet}
			<ListRow
				title={service.title}
				description={[service.connected, service.account ?? ''].filter(Boolean)}
				icon={service.icon}
				trailing={done}
			/>
		{:else}
			<ListRow
				title={service.title}
				description={service.body}
				icon={service.icon}
				chevron
				onclick={service.open}
			/>
		{/if}
	{/each}
</ListGroup>

<style>
	.done {
		display: grid;
		color: var(--success);
	}

	.done :global(svg) {
		inline-size: 20px;
		block-size: 20px;
	}
</style>
