<script lang="ts">
	import Crashes from '#lib/app/Crashes.svelte';
	import Detail from '#lib/app/Detail.svelte';
	import { openInsights } from '#lib/app/source.svelte.ts';

	const { crashes, webErrors } = openInsights();
</script>

<Detail title="Crashes" about="What broke in the last 7 days." sources={[crashes, webErrors]}>
	<Crashes {crashes} {webErrors} />
</Detail>
