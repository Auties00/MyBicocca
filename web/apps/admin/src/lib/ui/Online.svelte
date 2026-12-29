<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import Avatar from './Avatar.svelte';
	import Self from './Online.svelte';

	/** Says that someone is connected, on the lower right corner of the box it is in. */
	let { size = 13 }: { size?: number } = $props();
</script>

<span class="dot" style:--dot="{size}px"></span>

{#snippet preview()}
	<div style="position: relative; display: grid; inline-size: fit-content">
		<Avatar id="Ada" name="Ada" size={44} /><Self />
	</div>
{/snippet}

<style>
	/* The ring is the colour of what is behind it, so that it cuts the dot out. */
	.dot {
		position: absolute;
		inset: auto var(--in, -1px) var(--in, -1px) auto;
		z-index: 2;
		inline-size: var(--dot);
		block-size: var(--dot);
		border-radius: 50%;
		background: var(--success-solid);
		box-shadow: 0 0 0 3px var(--ring, var(--surface));
	}
</style>
