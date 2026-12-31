<script lang="ts">
	import Detail from '#lib/app/Detail.svelte';
	import Services from '#lib/app/Services.svelte';
	import { openInsights } from '#lib/app/source.svelte.ts';

	const { services } = openInsights();
</script>

<Detail
	title="University services"
	about="How the servers behind the app answer it, as the apps themselves met them."
	sources={[services]}
>
	<Services source={services} />
</Detail>
