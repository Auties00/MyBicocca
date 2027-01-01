<script lang="ts" module>
	export { preview };

	const sample = $state({ n: 1248 });
</script>

<script lang="ts">
	import { cubicOut } from 'svelte/easing';
	import Button from './Button.svelte';
	import Self from './Rolling.svelte';
	import { still } from './still.ts';

	/** A text whose numbers roll over when they change. What is there first just stands there. */
	let { text }: { text: string } = $props();

	/** Every second part is a number. */
	const parts = $derived(text.split(/(\d(?:[\d.,]*\d)?)/));

	const roll = (_: Element, { from }: { from: number }) => ({
		duration: still() ? 0 : 320,
		easing: cubicOut,
		css: (t: number, u: number) => `opacity: ${t}; translate: 0 ${from * u * 0.6}em`
	});
</script>

{#each parts as part, i (i)}{#if i % 2 === 0}{part}{:else}<span class="number"
			><span class="sr-only">{part}</span><span aria-hidden="true"
				>{#each part as digit, at (part.length - at)}<span class="digit"
						>{#key digit}<span in:roll={{ from: 1 }} out:roll={{ from: -1 }}>{digit}</span
							>{/key}</span
					>{/each}</span
			></span
		>{/if}{/each}

{#snippet preview()}
	<div style="display: flex; align-items: baseline; gap: 16px">
		<b class="figures" style="font: 700 2.25rem / 1.06 var(--font-ui)">
			<Self text={sample.n.toLocaleString('en-GB')} />
		</b>
		<p><Self text="{sample.n % 7} open, {sample.n % 5} ready" /></p>
		<Button onclick={() => (sample.n += 193)}>More</Button>
	</div>
{/snippet}

<style>
	.number {
		position: relative;
		white-space: nowrap;
	}

	.digit {
		display: inline-grid;
	}

	.digit > span {
		grid-area: 1 / 1;
	}
</style>
