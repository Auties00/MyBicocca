<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { PLATFORMS, type Platform } from '@mybicocca/lab-server/protocol';
	import Segments from '#lib/ui/Segments.svelte';
	import Self from './Platforms.svelte';
	import { PLATFORM_NAMES } from './words.ts';

	/** Of which of the apps the numbers below are; null is all of them. */
	let { only = $bindable(null) }: { only?: Platform | null } = $props();
</script>

<Segments
	label="Platform"
	options={[
		{ value: 'all', text: 'All' },
		...PLATFORMS.map((p) => ({ value: p, text: PLATFORM_NAMES[p] }))
	]}
	value={only ?? 'all'}
	onchange={(p) => (only = p === 'all' ? null : (p as Platform))}
/>

{#snippet preview()}
	<Self />
{/snippet}
