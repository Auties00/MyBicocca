<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import Online from '#lib/ui/Online.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { DEMO_PEOPLE, demoLab } from './demo.ts';
	import Face from './Face.svelte';
	import Self from './FaceButton.svelte';
	import type { Lab } from './lab.ts';

	interface Props {
		lab: Lab;
		/** One of their emails. */
		who: string;
		size?: number;
		/** Says that they are here now. */
		online?: boolean;
		/** The tooltip, if their name isn't enough or is already next to it. */
		tip?: string;
		/** What it does, for screen readers. */
		label?: string;
		/** Instead of showing their profile. */
		onclick?: () => void;
	}

	/** Someone's picture, which opens their profile. */
	let { lab, who, size, online = false, tip, label, onclick }: Props = $props();

	const name = $derived(lab.venue.nameOf(who));
</script>

<button
	type="button"
	aria-label={label ?? `Profile of ${name}`}
	onclick={onclick ?? (() => lab.showProfile(who))}
	{@attach tooltip(() => ({ text: tip ?? name }))}
>
	<Face {lab} who={{ kind: 'person', id: who, name: who }} {size} />
	{#if online}<Online />{/if}
</button>

{#snippet preview()}
	{@const demo = demoLab()}
	<div style="display: flex; align-items: center; gap: 12px">
		{#each DEMO_PEOPLE.slice(0, 3) as one, i (one.id)}
			<Self lab={demo} who={one.id} size={[44, 32, 22][i]} online={i === 0} />
		{/each}
	</div>
{/snippet}

<style>
	button {
		position: relative;
		display: grid;
		flex: none;
		border-radius: 50%;
	}

	/* Small ones are easier to hit than they look. */
	button::before {
		position: absolute;
		inset: -4px;
		border-radius: 50%;
		content: '';
	}

	@media (hover: hover) {
		button:hover > :global(.avatar) {
			box-shadow: 0 0 0 2px var(--border-strong);
		}
	}
</style>
