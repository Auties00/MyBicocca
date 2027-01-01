<script lang="ts">
	import Detail from '#lib/app/Detail.svelte';
	import { EMBLEMS } from '#lib/app/emblems.ts';
	import { overall, servicesInFigures } from '#lib/app/overall.ts';
	import Services from '#lib/app/Services.svelte';
	import { openInsights } from '#lib/app/source.svelte.ts';

	const { services } = openInsights();
	const mood = $derived(services.found ? overall(services.found).mood : 'quiet');
</script>

<Detail
	look={mood}
	{...EMBLEMS[mood]}
	title="University services"
	about="How the servers behind the app answer it, as the apps themselves met them."
	figures={services.found ? servicesInFigures(services.found) : services.problem ? [] : null}
	sources={[services]}
>
	<Services source={services} />
</Detail>
