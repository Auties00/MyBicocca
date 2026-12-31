<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Area, Level } from '@mybicocca/lab-server/protocol';
	import { LEVELS } from '@mybicocca/lab-server/rights';
	import { AREA_TEXTS, LEVEL_NAMES, levelsOf } from './areas.ts';
	import Self from './Levels.svelte';

	interface Props {
		area: Area;
		value: Level;
		/** The highest that whoever chooses may give. */
		most?: Level;
		onchange: (level: Level) => void;
	}

	let { area, value, most = 'edit', onchange }: Props = $props();

	const id = $props.id();
	const beyond = (level: Level) => LEVELS.indexOf(level) > LEVELS.indexOf(most);
</script>

<div class="levels" role="radiogroup" aria-label={AREA_TEXTS[area].name}>
	{#each levelsOf(area) as level (level)}
		<label>
			<input
				class="sr-only"
				type="radio"
				name={id}
				checked={level === value}
				disabled={beyond(level)}
				onchange={() => onchange(level)}
			/>
			<span>{LEVEL_NAMES[level]}</span>
		</label>
	{/each}
</div>

{#snippet preview()}
	<div style="display: flex; flex-wrap: wrap; gap: 16px">
		{#each ['none', 'view', 'edit'] as const as one (one)}
			<Self area="map" value={one} onchange={() => undefined} />
		{/each}
		<Self area="pulls" value="view" onchange={() => undefined} />
		<Self area="map" value="none" most="view" onchange={() => undefined} />
	</div>
{/snippet}

<style>
	.levels {
		display: inline-grid;
		grid-auto-flow: column;
		grid-auto-columns: 64px;
		padding: 3px;
		border-radius: 13px;
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--border);
	}

	label {
		position: relative;
		display: grid;
	}

	span {
		display: grid;
		place-items: center;
		min-block-size: 30px;
		border-radius: 10px;
		color: var(--text-muted);
		font: var(--type-ui-strong);
		transition: background-color 140ms var(--ease-out);
	}

	input:checked + span {
		background: var(--container);
		color: var(--on-container);
	}

	input:focus-visible + span {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	input:disabled + span {
		opacity: 0.45;
		cursor: not-allowed;
	}

	@media (hover: hover) {
		input:not(:checked, :disabled) + span:hover {
			background: var(--surface-hover);
			color: var(--text);
		}
	}

	@media (pointer: coarse) {
		span {
			min-block-size: 40px;
		}
	}
</style>
