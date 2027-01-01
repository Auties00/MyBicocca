<script lang="ts">
	import IconCrash from '~icons/material-symbols/bolt-outline';
	import Crashes from '#lib/app/Crashes.svelte';
	import Detail from '#lib/app/Detail.svelte';
	import { crashesInFigures, crashLook } from '#lib/app/overall.ts';
	import { openInsights } from '#lib/app/source.svelte.ts';

	const { crashes, webErrors } = openInsights();
	const loading = $derived([crashes, webErrors].some((s) => !s.found && !s.problem));
</script>

<Detail
	look={crashLook(crashes.found)}
	icon={IconCrash}
	shape="cookie4"
	title="Crashes"
	about="What broke in the last 7 days."
	figures={loading ? null : crashesInFigures(crashes.found, webErrors.found)}
	sources={[crashes, webErrors]}
>
	<Crashes {crashes} {webErrors} />
</Detail>
