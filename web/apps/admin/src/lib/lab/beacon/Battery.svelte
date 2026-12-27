<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Item, Reading } from '@mybicocca/lab-server/protocol';
	import Icon0 from '~icons/material-symbols/battery-0-bar-rounded';
	import Icon2 from '~icons/material-symbols/battery-2-bar-rounded';
	import Icon3 from '~icons/material-symbols/battery-3-bar-rounded';
	import Icon5 from '~icons/material-symbols/battery-5-bar-rounded';
	import Icon6 from '~icons/material-symbols/battery-6-bar-rounded';
	import IconFull from '~icons/material-symbols/battery-full-rounded';
	import { estimate, isFlat, type Level } from './battery.ts';
	import Self from './Battery.svelte';

	interface Props {
		fields: Item<'beacon'>['fields'];
		reading: Reading | undefined;
		/** Leaves the word out where there is little room. */
		small?: boolean;
	}

	/** How full the battery should be, unless a phone measured that it is nearly flat. */
	let { fields, reading, small = false }: Props = $props();

	const ICONS: Record<Level, typeof Icon0> = {
		New: IconFull,
		Great: Icon6,
		Good: Icon5,
		Low: Icon3,
		'Very low': Icon2,
		Dying: Icon0
	};

	const flat = $derived(isFlat(fields, reading));
	const guess = $derived(estimate(fields));
	const volts = $derived(reading?.battMv ? `${(reading.battMv / 1000).toFixed(2)} V` : '');
	const level = $derived(flat ? 'Dying' : guess?.level);
	const Icon = $derived(level && ICONS[level]);
</script>

{#if level || volts}
	<span class={['battery', 'figures', level?.replace(' ', '-').toLowerCase()]}>
		{#if Icon}<Icon aria-hidden="true" />{/if}
		<span class="sr-only">Battery</span>
		{#if flat || !guess}{volts}
		{:else}{small ? '' : `${level} `}{Math.round(guess.left * 100)}%{/if}
	</span>
{/if}

{#snippet preview()}
	{@const days = [0, 500, 900, 1200, 1400, 1600]}
	{@const seenAtMs = Date.now()}
	{#each ['light', 'dark'] as theme (theme)}
		<div style="display: flex; gap: 20px; color-scheme: {theme}; background: var(--surface)">
			{#each days as d (d)}
				{@const since = seenAtMs - d * 86_400_000}
				<Self
					fields={{
						label: 'B1',
						building: 'Demo',
						status: 'mounted',
						slots: ['UID'],
						batteryResetAtMs: since
					}}
					reading={undefined}
				/>
			{/each}
			{#each [3210, 2610] as battMv (battMv)}
				<Self
					fields={{ label: 'B1', building: 'Demo', status: 'mounted' }}
					reading={{ beacon: 'b1', battMv, seenAtMs }}
				/>
			{/each}
		</div>
	{/each}
{/snippet}

<style>
	.battery {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: 2px;
		color: var(--text-muted);
		font: var(--type-label);
		white-space: nowrap;
	}

	.battery > :global(svg) {
		inline-size: 15px;
		block-size: 15px;
		rotate: 90deg;
	}

	.new {
		color: light-dark(#166534, #4ade80);
	}

	.great {
		color: light-dark(#3f6212, #a3e635);
	}

	.good {
		color: light-dark(#854d0e, #facc15);
	}

	.low {
		color: light-dark(#9a3412, #fb923c);
	}

	.very-low {
		color: light-dark(#b91c1c, #f87171);
	}

	.dying {
		color: light-dark(#991b1b, #ff6b6b);
	}
</style>
