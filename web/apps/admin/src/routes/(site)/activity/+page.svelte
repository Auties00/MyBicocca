<script lang="ts">
	import Activity from '#lib/activity/Activity.svelte';
	import { buildingApi, deeds } from '#lib/api.ts';
	import { getSite } from '#lib/people/site.svelte.ts';

	const site = $derived(getSite()());

	type Api = ReturnType<typeof buildingApi>;

	const byBuilding = async <T,>(area: 'map' | 'recordings', ask: (api: Api) => Promise<T>) => {
		const buildings = site.may('map', 'view') && site.may(area, 'view') ? site.me.buildings : [];
		return new Map(
			await Promise.all(buildings.map(async (b) => [b, await ask(buildingApi(b))] as const))
		);
	};
</script>

<Activity
	crowd={site}
	{deeds}
	edited={() => byBuilding('map', (api) => api.edited())}
	sent={() => byBuilding('recordings', (api) => api.recordings())}
/>
