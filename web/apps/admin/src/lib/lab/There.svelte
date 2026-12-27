<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Present } from '@mybicocca/lab-server/protocol';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { demoLab } from './demo.ts';
	import Face from './Face.svelte';
	import type { Lab } from './lab.ts';
	import { namedTogether } from './others.ts';
	import Self from './There.svelte';

	interface Props {
		lab: Lab;
		who: readonly Present[] | undefined;
		size?: number;
	}

	/** The faces of the others who have an item open. */
	let { lab, who: there, size = 22 }: Props = $props();
</script>

{#if there}
	{@const { who: names, have } = namedTogether(there.map((p) => lab.venue.nameOf(p.id)))}
	{@const text = `${names} ${have} this open`}
	<span class="there" {@attach tooltip(() => ({ text }))}>
		{#each there.slice(0, 3) as who (who.id)}
			<!-- The row around it is a button already; the title bar has the same for the keyboard. -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<span
				class="one"
				onclick={(e) => {
					e.stopPropagation();
					lab.showProfile(who.id);
				}}
			>
				<Face {lab} {who} {size} />
			</span>
		{/each}
		<span class="sr-only">{text}</span>
	</span>
{/if}

{#snippet preview()}
	{@const demo = demoLab()}
	<div><Self lab={demo} who={demo.venue.people.slice(0, 2)} /></div>
{/snippet}

<style>
	.there {
		display: flex;
		flex: none;
	}

	.one {
		display: grid;
	}

	.one + .one {
		margin-inline-start: -6px;
	}
</style>
