<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Area, Level } from '@mybicocca/lab-server/protocol';
	import { LEVELS } from '@mybicocca/lab-server/rights';
	import Segments from '#lib/ui/Segments.svelte';
	import { AREA_TEXTS, LEVEL_NAMES, levelsOf } from './areas.ts';
	import Self from './Levels.svelte';

	interface Props {
		area: Area;
		value: Level;
		/** The highest that whoever chooses may give. */
		most?: Level;
		onchange: (level: Level) => void;
	}

	let { area, value, most = 'edit', onchange }: Props = $props();

	const beyond = (level: Level) => LEVELS.indexOf(level) > LEVELS.indexOf(most);
</script>

<Segments
	label={AREA_TEXTS[area].name}
	options={levelsOf(area).map((level) => ({
		value: level,
		text: LEVEL_NAMES[level],
		disabled: beyond(level)
	}))}
	{value}
	{onchange}
/>

{#snippet preview()}
	<div style="display: flex; flex-wrap: wrap; gap: 16px">
		{#each ['none', 'view', 'edit'] as const as one (one)}
			<Self area="map" value={one} onchange={() => undefined} />
		{/each}
		<Self area="pulls" value="view" onchange={() => undefined} />
		<Self area="map" value="none" most="view" onchange={() => undefined} />
	</div>
{/snippet}
