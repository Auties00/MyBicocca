<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import type { DeadlinesQuery } from '../deadlines.svelte.ts';
	import { serviceGroups } from '../hub.ts';
	import DeadlinesCard from './DeadlinesCard.svelte';
	import ServiceGroupList from './ServiceGroupList.svelte';

	interface Props {
		deadlines: DeadlinesQuery;
	}

	let { deadlines }: Props = $props();
</script>

<Page width="dashboard">
	<PageHeader title={m.shell_services()} />
	<div class="hub">
		<DeadlinesCard {deadlines} />
		<div class="groups">
			{#each serviceGroups as group (group)}
				<ServiceGroupList {group} />
			{/each}
		</div>
	</div>
</Page>

<style>
	.hub {
		display: grid;
		gap: var(--sp-5);
	}

	.groups {
		display: grid;
		gap: var(--sp-6);
		align-items: start;
	}

	/*
	 * Teaching over fees, bookings over documents: seven rows each, so both columns end on one line. The
	 * row between them belongs to the taller card of either side.
	 */
	@container page (width >= 620px) {
		.groups {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			grid-template-rows: auto auto auto;
			gap: var(--sp-5);
		}

		.groups > :global(:nth-child(1)) {
			grid-area: 1 / 1;
		}

		.groups > :global(:nth-child(2)) {
			grid-area: 1 / 2 / span 2;
		}

		.groups > :global(:nth-child(3)) {
			grid-area: 3 / 2;
		}

		.groups > :global(:nth-child(4)) {
			grid-area: 2 / 1 / span 2;
		}
	}
</style>
