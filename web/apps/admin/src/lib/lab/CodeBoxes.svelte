<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import IconCheck from '~icons/material-symbols/check';
	import { FAST_OUT_SLOW_IN, spring } from '#lib/ui/spring.ts';
	import { CIRCLE, SUN } from '#lib/ui/sun.ts';
	import Self from './CodeBoxes.svelte';

	interface Props {
		code: string;
		/** Beside the line under it. */
		children?: Snippet;
	}

	/** The phone app's support code: a port of its `ReadOnlyCodeBoxes`, with the same timings. */
	let { code, children }: Props = $props();

	const HALF = 4;
	const spaced = $derived(`${code.slice(0, HALF)} ${code.slice(HALF)}`);

	let grid = $state<HTMLElement>();
	let badge = $state<HTMLElement>();
	let said = $state('');
	let playing: Animation[] = [];

	async function copy() {
		try {
			await navigator.clipboard.writeText(spaced);
		} catch {
			said = "The browser didn't let it be copied";
			return;
		}
		said = 'Copied';
		navigator.vibrate?.(8);
		play();
	}

	function play(): void {
		for (const one of playing) one.cancel();
		playing = [];
		const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
		const run = (node: Element, frames: Keyframe[], timing: number | KeyframeAnimationOptions) =>
			playing.push(node.animate(frames, timing));

		const pop = spring(0.5, 400, 0.8);
		const melt = spring(0.75, 200);
		const leaving = Math.max(pop.duration, melt.duration) + 1050;
		const total = leaving + 210;
		const small = { scale: 0.2, translate: '0 -8px' };
		const away = { scale: still ? 1 : 0, translate: still ? '0 0' : '0 -10px' };
		const whole = { scale: 1, translate: '0 0' };
		run(
			badge!,
			[
				{ ...(still ? whole : small), easing: pop.easing },
				{ ...whole, offset: pop.duration / total },
				{ ...whole, offset: leaving / total, easing: FAST_OUT_SLOW_IN },
				away
			],
			total
		);
		run(
			badge!,
			[
				{ opacity: 1 },
				{ opacity: 1, offset: leaving / total, easing: FAST_OUT_SLOW_IN },
				{ opacity: 0, offset: (leaving + 190) / total },
				{ opacity: 0 }
			],
			total
		);
		if (still) return;
		run(badge!.firstElementChild!, [{ clipPath: CIRCLE }, { clipPath: SUN }], melt);

		const back = spring(0.5, 1500, 0.035);
		const pressed = 80;
		run(
			grid!,
			[
				{ scale: 1, easing: FAST_OUT_SLOW_IN },
				{ scale: 0.965, offset: pressed / (pressed + back.duration), easing: back.easing },
				{ scale: 1 }
			],
			pressed + back.duration
		);
		[...grid!.children].forEach((box, i) =>
			run(
				box,
				[
					{
						offset: 0,
						backgroundColor: 'color-mix(in srgb, var(--flash) 85%, var(--box))',
						color: 'color-mix(in srgb, var(--on-flash) 70%, var(--text))',
						boxShadow: 'inset 0 0 0 1.8px var(--accent)'
					}
				],
				{ delay: 24 * i, duration: 520, easing: FAST_OUT_SLOW_IN }
			)
		);
	}

	$effect(() => {
		if (!said) return;
		const timer = setTimeout(() => (said = ''), 2500);
		return () => clearTimeout(timer);
	});
</script>

<div class="code">
	<button onclick={copy} aria-label="Copy the code {[...spaced].join(' ')}">
		<span class="grid" bind:this={grid} aria-hidden="true">
			{#each code as letter, i (i)}<span class="box">{letter}</span>{/each}
		</span>
		<span class="badge" bind:this={badge} aria-hidden="true">
			<span style:clip-path={SUN}><IconCheck /></span>
		</span>
	</button>
	<div class="foot">
		<p role="status">{said || 'Tap code to copy'}</p>
		{@render children?.()}
	</div>
</div>

{#snippet preview()}
	<div style="display: flex; flex-wrap: wrap; gap: 32px">
		<div style="inline-size: 560px"><Self code="K7QMW3XH" /></div>
		<div style="inline-size: 300px"><Self code="2BCDEFGH" /></div>
	</div>
{/snippet}

<style>
	.code {
		--box: var(--surface-hover);
		/* On the same side of the letters as the boxes, or these would vanish half way. */
		--flash: var(--app-primary-container);
		--on-flash: var(--app-on-primary-container);
		display: grid;
		gap: 10px;
		container-type: inline-size;
	}

	button {
		position: relative;
		display: grid;
		place-items: center;
		inline-size: 100%;
		border-radius: 14px;
	}

	button:focus-visible {
		outline-offset: 5px;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 8px;
		inline-size: 100%;
	}

	.box {
		display: grid;
		place-items: center;
		min-block-size: 48px;
		padding-block: 9px;
		border-radius: 14px;
		background: var(--box);
		box-shadow: inset 0 0 0 1px var(--border);
		color: var(--text);
		font:
			700 1.375rem / 1.27 ui-monospace,
			'Cascadia Mono',
			Menlo,
			Consolas,
			'Roboto Mono',
			monospace;
	}

	@container (min-width: 440px) {
		.grid {
			grid-template-columns: repeat(8, minmax(0, 1fr));
		}

		/* The two halves stay apart, as they are when copied. */
		.box:nth-child(4) {
			margin-inline-end: 6px;
		}

		.box:nth-child(5) {
			margin-inline-start: 6px;
		}
	}

	.badge {
		position: absolute;
		opacity: 0;
		filter: drop-shadow(0 3px 5px var(--case-shadow));
		pointer-events: none;
	}

	.badge > span {
		display: grid;
		place-items: center;
		inline-size: 54px;
		block-size: 54px;
		background: var(--accent);
		color: var(--on-accent);
	}

	.badge :global(svg) {
		inline-size: 26px;
		block-size: 26px;
	}

	.foot {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 4px 16px;
	}

	p {
		color: var(--text-muted);
		font: var(--type-label);
	}
</style>
