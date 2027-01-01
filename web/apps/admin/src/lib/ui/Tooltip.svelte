<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { keysOf, shownTip, tooltip } from './tooltip.svelte.ts';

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
		const [it, side] = [box, tip.side ?? 'top'];
		// Not at once: a menu that closes focuses its button, and until it has closed the browser
		// throws when something else opens.
		const soon = setTimeout(() => {
			// Again after a dialog opened, so it lies above it.
			if (it.matches(':popover-open')) it.hidePopover();
			it.showPopover();
			place(on, side);
		});
		return () => clearTimeout(soon);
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
		// On whole pixels, or the thin edges of the keys blur.
		box.style.left = `${Math.round(Math.max(EDGE, Math.min(x, innerWidth - w - EDGE)))}px`;
		box.style.top = `${Math.round(Math.max(EDGE, Math.min(y, innerHeight - h - EDGE)))}px`;
	}
</script>

<svelte:window
	onkeydown={(e) => ['Escape', 'Enter', ' '].includes(e.key) && shownTip.hide()}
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
	<span class="text">{tip?.text}</span>
	{#if tip?.keys}
		<span class="keys">
			{#each keysOf(tip.keys) as key (key)}<kbd><span>{key}</span></kbd>{/each}
		</span>
	{/if}
</div>

{#snippet preview()}
	<div style="display: flex; gap: 8px">
		{#each [['top', 'I'], ['right', 'Ctrl+Shift+Z'], ['bottom', undefined]] as const as [side, keys] (side)}
			<button {@attach tooltip(() => ({ text: `Opens on the ${side}`, keys, side }))}>
				{side}
			</button>
		{/each}
	</div>
{/snippet}

<style>
	/* Dark in both themes, so the keys look the same everywhere. */
	.tip {
		position: fixed;
		inset: auto;
		align-items: baseline;
		gap: 7px;
		inline-size: max-content;
		max-inline-size: min(280px, 100vw - 12px);
		margin: 0;
		padding: 0 8px;
		border-radius: 6px;
		background: #1e1e1e;
		box-shadow: 0 2px 10px #000000a6;
		color: #fff;
		font: 500 0.75rem / 17px var(--font-ui);
	}

	.tip:popover-open {
		display: flex;
	}

	.text {
		padding-block: 6px;
		overflow-wrap: anywhere;
		white-space: pre-line;
	}

	.keys {
		display: flex;
		flex: none;
		gap: 3px;
		margin-block: 4px;
	}

	/* A key seen from a little in front: its base peeks out from under its top. */
	kbd {
		padding-block-end: 3px;
		border: 1px solid #424242;
		border-radius: 4px;
		background: #181818;
		font: inherit;
	}

	kbd span {
		display: block;
		align-content: center;
		block-size: calc(0.75rem + 4px);
		/* A hair lower: letters go on whole pixels, and would round up. */
		padding: 0.7px 4px 0;
		border: 1px solid #666;
		border-radius: 3px;
		background: #464646;
		line-height: 14px;
		white-space: nowrap;
	}

	/* Centres the capitals themselves instead of their line. */
	@supports (text-box: trim-both cap alphabetic) {
		.text,
		kbd span {
			text-box: trim-both cap alphabetic;
		}

		.text {
			padding-block: 10.25px;
		}

		.text:has(+ .keys) {
			padding-block: 8px;
		}
	}
</style>
