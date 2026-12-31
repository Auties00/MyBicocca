<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import IconPassed from '~icons/material-symbols/check-circle';
	import IconRunning from '~icons/material-symbols/progress-activity';
	import IconWaiting from '~icons/material-symbols/back-hand';
	import IconNone from '~icons/material-symbols/do-not-disturb-on-outline';
	import IconStopped from '~icons/material-symbols/block';
	import IconFailed from '~icons/material-symbols/cancel';
	import type { RunState } from './github.ts';
	import Self from './StateIcon.svelte';
	import { STATE_NAMES } from './words.ts';

	interface Props {
		/** Undefined while nobody told yet. */
		state: RunState | 'none' | undefined;
		size?: number;
		/** Said by the text next to it. */
		silent?: boolean;
	}

	let { state, size = 20, silent = false }: Props = $props();

	const ICONS = {
		passed: IconPassed,
		running: IconRunning,
		waiting: IconWaiting,
		none: IconNone,
		stopped: IconStopped,
		failed: IconFailed
	};
	const Icon = $derived(state && ICONS[state]);
</script>

<span class={['state', state ?? 'unknown']} style:--size="{size}px">
	{#if Icon}<Icon aria-hidden="true" />{/if}
	{#if !silent}<span class="sr-only">{state ? STATE_NAMES[state] : 'Not known yet'}</span>{/if}
</span>

{#snippet preview()}
	<div style="display: flex; gap: 12px">
		{#each ['passed', 'running', 'waiting', 'stopped', 'failed', 'none', undefined] as const as one (one)}
			<Self state={one} />
		{/each}
	</div>
{/snippet}

<style>
	.state {
		display: inline-grid;
		flex: none;
		color: var(--text-muted);
	}

	.state > :global(svg) {
		inline-size: var(--size);
		block-size: var(--size);
	}

	.unknown {
		inline-size: calc(var(--size) - 2px);
		block-size: calc(var(--size) - 2px);
		margin: 1px;
		border: 2px dashed var(--border-strong);
		border-radius: 50%;
	}

	.passed {
		color: var(--success);
	}

	.failed {
		color: var(--danger);
	}

	.running,
	.waiting {
		color: var(--warning);
	}

	.running > :global(svg) {
		animation: turn 1.1s linear infinite;
	}

	@keyframes turn {
		to {
			rotate: 1turn;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.running > :global(svg) {
			animation: none;
		}
	}
</style>
