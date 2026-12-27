<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { shownTip, tooltip } from './tooltip.svelte.ts';

	const GAP = 8;
	const EDGE = 6;

	let box = $state<HTMLElement>();
	const tip = $derived(shownTip.of?.tip());

	$effect(() => {
		const on = shownTip.of?.on;
		if (!box) return;
		if (!on || !tip) {
			if (box.matches(':popover-open')) box.hidePopover();
			return;
		}
		// Again after a dialog opened, so it lies above it.
		if (box.matches(':popover-open')) box.hidePopover();
		box.showPopover();
		void tick().then(() => place(on, tip.side ?? 'top'));
	});

	function place(on: HTMLElement, side: 'top' | 'right' | 'bottom'): void {
		if (!box) return;
		const a = on.getBoundingClientRect();
		const { offsetWidth: w, offsetHeight: h } = box;
		let x = a.left + a.width / 2 - w / 2;
		let y = a.top - h - GAP;
		if (side === 'right') {
			x = a.right + GAP;
			y = a.top + a.height / 2 - h / 2;
			if (x + w > innerWidth - EDGE) x = a.left - w - GAP;
		} else if (side === 'bottom' || y < EDGE) {
			y = a.bottom + GAP;
			if (y + h > innerHeight - EDGE) y = a.top - h - GAP;
		}
		box.style.left = `${Math.max(EDGE, Math.min(x, innerWidth - w - EDGE))}px`;
		box.style.top = `${Math.max(EDGE, Math.min(y, innerHeight - h - EDGE))}px`;
	}
</script>

<svelte:window
	onkeydown={(e) => e.key === 'Escape' && shownTip.hide()}
	onscrollcapture={() => shownTip.of && shownTip.hide()}
	onresize={() => shownTip.hide()}
	onpointerdowncapture={() => shownTip.hide()}
/>

<!-- Controls have their own names, so this only repeats what a screen reader already says. -->
<div
	bind:this={box}
	class="tip"
	popover="manual"
	aria-hidden="true"
	onpointerenter={() => shownTip.stay()}
	onpointerleave={() => shownTip.leave()}
>
	{tip?.text}{#if tip?.keys}<kbd>{tip.keys}</kbd>{/if}
</div>

{#snippet preview()}
	<div style="display: flex; gap: 8px">
		{#each ['top', 'right', 'bottom'] as const as side (side)}
			<button {@attach tooltip(() => ({ text: `Opens on the ${side}`, keys: 'V', side }))}>
				{side}
			</button>
		{/each}
	</div>
{/snippet}

<style>
	.tip {
		position: fixed;
		inset: auto;
		align-items: center;
		gap: 8px;
		inline-size: max-content;
		max-inline-size: min(280px, 100vw - 12px);
		margin: 0;
		padding: 6px 10px;
		border-radius: 9px;
		background: var(--text);
		color: var(--bg);
		font: var(--type-meta);
		overflow-wrap: anywhere;
		white-space: pre-line;
	}

	.tip:popover-open {
		display: flex;
	}

	kbd {
		padding: 1px 6px;
		border-radius: 5px;
		background: color-mix(in oklab, var(--bg) 22%, transparent);
		font: var(--type-label);
		white-space: nowrap;
	}
</style>
