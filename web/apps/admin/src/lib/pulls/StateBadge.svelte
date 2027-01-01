<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import IconPassed from '~icons/material-symbols/check';
	import IconFailed from '~icons/material-symbols/close';
	import IconNone from '~icons/material-symbols/remove';
	import IconStopped from '~icons/material-symbols/stop-outline';
	import IconWaiting from '~icons/material-symbols/back-hand-outline';
	import Loading from '#lib/ui/Loading.svelte';
	import ShapeBadge from '#lib/ui/ShapeBadge.svelte';
	import type { RunState } from './github.ts';
	import Self from './StateBadge.svelte';

	/** How the checks went, as a shape that can be told apart without its colour; the text next to it has to say the same. Undefined while nobody told yet. */
	let { state }: { state: RunState | 'none' | undefined } = $props();

	const LOOKS = {
		passed: { shape: 'cookie9', icon: IconPassed },
		failed: { shape: 'softBurst', icon: IconFailed },
		waiting: { shape: 'puffyDiamond', icon: IconWaiting },
		stopped: { shape: 'pentagon', icon: IconStopped },
		none: { shape: 'cookie6', icon: IconNone }
	} as const;
</script>

<span class={state ?? 'unknown'} aria-hidden="true">
	{#if state === 'running'}
		<Loading size={34} />
	{:else if state}
		<ShapeBadge {...LOOKS[state]} />
	{/if}
</span>

{#snippet preview()}
	<div style="display: flex; gap: 12px">
		{#each ['passed', 'running', 'waiting', 'stopped', 'failed', 'none', undefined] as const as one (one)}
			<Self state={one} />
		{/each}
	</div>
{/snippet}

<style>
	span {
		--shape: #381e29;
		--ink: var(--text-muted);
		display: grid;
		place-items: center;
		inline-size: 40px;
		block-size: 40px;
	}

	.unknown::before {
		inline-size: 34px;
		block-size: 34px;
		border: 2px dashed var(--border-strong);
		border-radius: 50%;
		content: '';
	}

	.passed {
		--shape: #15462b;
		--ink: var(--success);
	}

	.failed {
		--shape: #8a3415;
		--ink: #ffe3d8;
	}

	.waiting {
		--shape: #55410f;
		--ink: var(--figure-fair);
	}

	.running {
		--loading: var(--warning);
	}
</style>
