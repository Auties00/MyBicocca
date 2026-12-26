<script lang="ts">
	import IconBookOpen from '~icons/ph/book-open';
	import IconCheckCircle from '~icons/ph/check-circle';
	import IconPlug from '~icons/ph/plug';
	import IconSnowflake from '~icons/ph/snowflake';
	import IconWheelchair from '~icons/ph/wheelchair';
	import IconWifi from '~icons/ph/wifi-high';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Chip from '#lib/ui/Chip.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import type { Icon } from '#lib/ui/types.ts';
	import { facilities, type FacilityKind } from '../model.ts';
	import { siteDetailsQuery } from '../queries.ts';

	interface Props {
		siteId: string;
	}

	let { siteId }: Props = $props();

	const details = query(() => session.current && siteDetailsQuery(session.current, siteId));
	const list = $derived(details.data && facilities(details.data));
	const gate = new LoadingGate(() => details.data === undefined && !details.error);

	/* Affluences names them in Italian only: the ones the app knows read in the student's language. */
	const known: Record<FacilityKind, { icon: Icon; label: () => string }> = {
		accessibility: { icon: IconWheelchair, label: m.library_facility_accessibility },
		power: { icon: IconPlug, label: m.library_facility_power },
		wifi: { icon: IconWifi, label: m.library_facility_wifi },
		ac: { icon: IconSnowflake, label: m.library_facility_ac },
		study_room: { icon: IconBookOpen, label: m.library_facility_study_room }
	};
</script>

{#if list && list.length > 0}
	<ul class="facilities" role="list">
		{#each list as { kind, name } (name)}
			<li>
				<Chip icon={kind ? known[kind].icon : IconCheckCircle}>
					{kind ? known[kind].label() : name}
				</Chip>
			</li>
		{/each}
	</ul>
{:else if !list && !details.error}
	<!-- In place of the ones most libraries have, unseen: as many lines, at any text size. -->
	<ul class="facilities coming" aria-hidden="true">
		{#each Object.values(known) as { icon, label } (label)}
			<li>
				<Chip {icon}>{label()}</Chip>
				{#if gate.visible}
					<div class="cover"><Skeleton height="100%" radius="var(--r-pill)" /></div>
				{/if}
			</li>
		{/each}
	</ul>
{/if}

<style>
	.facilities {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
		min-block-size: 32px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		max-inline-size: 100%;
	}

	.coming li {
		position: relative;
	}

	.coming :global(.chip) {
		visibility: hidden;
	}

	.cover {
		position: absolute;
		inset: 0;
	}
</style>
