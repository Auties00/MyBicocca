<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Present } from '@mybicocca/lab-server/protocol';
	import Avatar from '#lib/ui/Avatar.svelte';
	import { DEMO_PEOPLE, demoLab } from './demo.ts';
	import Self from './Face.svelte';
	import type { Lab } from './lab.ts';

	interface Props {
		lab: Lab;
		who: Pick<Present, 'kind' | 'id' | 'name'>;
		size?: number;
	}

	let { lab, who, size }: Props = $props();

	const { venue, account } = $derived(lab);
	const picture = $derived(who.kind === 'person' ? venue.profiles.get(who.id)?.picture : null);
</script>

<Avatar
	id={who.id}
	name={who.kind === 'person' ? venue.nameOf(who.id) : who.name}
	picture={picture ? account.pictureUrl(picture) : undefined}
	device={who.kind === 'device'}
	connected={who.kind === 'device'}
	{size}
/>

{#snippet preview()}
	{@const demo = demoLab()}
	<div style="display: flex; gap: 8px">
		{#each DEMO_PEOPLE as one (one.id)}<Self lab={demo} who={one} />{/each}
	</div>
{/snippet}
