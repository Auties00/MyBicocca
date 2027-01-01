<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import IconAgain from '~icons/material-symbols/refresh';
	import { when } from '#lib/when.ts';
	import Self from './Again.svelte';
	import Button from './Button.svelte';

	interface Props {
		/** When it was looked at last; 0 is never. */
		atMs: number;
		looking: boolean;
		onclick: () => void;
	}

	/** When something was looked at, and a button to look again. */
	let { atMs, looking, onclick }: Props = $props();
</script>

{#if atMs > 0}<span class="checked figures">Checked {when(atMs)}</span>{/if}
<Button
	icon={IconAgain}
	label="Check again"
	busy={looking}
	onclick={() => {
		if (!looking) onclick();
	}}
/>

{#snippet preview()}
	<div style="display: flex; align-items: center; gap: 12px">
		<Self atMs={Date.now()} looking={false} onclick={() => {}} />
		<Self atMs={0} looking onclick={() => {}} />
	</div>
{/snippet}
