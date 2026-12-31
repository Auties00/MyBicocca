<script lang="ts">
	import Activity from '#lib/activity/Activity.svelte';
	import { buildingApi, deeds } from '#lib/api.ts';
	import { getSite } from '#lib/people/site.svelte.ts';

	const site = $derived(getSite()());

	async function edited() {
		const buildings = site.may('map', 'view') ? site.me.buildings : [];
		return new Map(
			await Promise.all(buildings.map(async (b) => [b, await buildingApi(b).edited()] as const))
		);
	}
</script>

<Activity crowd={site} {deeds} {edited} />
