<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Tag } from '@mybicocca/lab-server/protocol';
	import IconLock from '~icons/ph/lock-simple-fill';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { DEMO_TAGS } from './demo.ts';
	import Self from './TagChip.svelte';

	/** Without a tag it says that someone is an owner. */
	let { tag }: { tag?: Pick<Tag, 'name' | 'hue'> } = $props();
</script>

{#if tag}
	<span class="chip" style:--hue={tag.hue}>{tag.name}</span>
{:else}
	<span
		class="chip owner"
		{@attach tooltip(() => ({
			text: "May always do everything. Owners are named in the server's own settings, so nobody can change it here"
		}))}
	>
		<IconLock aria-hidden="true" />Owner
	</span>
{/if}

{#snippet preview()}
	<div style="display: flex; flex-wrap: wrap; gap: 6px">
		<Self />
		{#each DEMO_TAGS as one (one.id)}<Self tag={one} />{/each}
		<Self tag={{ name: 'Twenty-four letters long', hue: 62 }} />
	</div>
{/snippet}

<style>
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-block-size: 22px;
		padding-inline: 8px;
		border-radius: 8px;
		background: light-dark(oklch(91% 0.045 var(--hue)), oklch(31% 0.05 var(--hue)));
		color: light-dark(oklch(34% 0.09 var(--hue)), oklch(88% 0.065 var(--hue)));
		font: var(--type-label);
		white-space: nowrap;
	}

	.owner {
		background: var(--container);
		color: var(--on-container);
	}

	.chip > :global(svg) {
		inline-size: 11px;
		block-size: 11px;
	}
</style>
