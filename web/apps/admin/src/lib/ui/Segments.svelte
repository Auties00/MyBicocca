<script lang="ts" module>
	export { preview };

	const sample = $state({ value: 'b' });
</script>

<script lang="ts" generics="T extends string">
	import Self from './Segments.svelte';

	interface Props {
		/** For screen readers. */
		label: string;
		options: readonly { value: T; text: string; disabled?: boolean }[];
		value: T;
		onchange: (value: T) => void;
		/** All together as wide as there is room for, instead of 64 pixels each. */
		wide?: boolean;
	}

	/** One of a few, all in view. */
	let { label, options, value, onchange, wide = false }: Props = $props();

	const id = $props.id();
</script>

<div class={['segments', { wide }]} role="radiogroup" aria-label={label}>
	{#each options as { value: one, text, disabled } (one)}
		<label>
			<input
				class="sr-only"
				type="radio"
				name={id}
				checked={one === value}
				{disabled}
				onchange={() => onchange(one)}
			/>
			<span>{text}</span>
		</label>
	{/each}
</div>

{#snippet preview()}
	{@const few = [
		{ value: 'a', text: 'One' },
		{ value: 'b', text: 'Two' },
		{ value: 'c', text: 'Three', disabled: true }
	]}
	{#each [false, true] as all (all)}
		<div style="inline-size: 320px">
			<Self
				label="Which"
				options={few}
				wide={all}
				value={sample.value}
				onchange={(next) => (sample.value = next)}
			/>
		</div>
	{/each}
{/snippet}

<style>
	.segments {
		display: inline-grid;
		grid-auto-flow: column;
		grid-auto-columns: 64px;
		padding: 3px;
		border-radius: 13px;
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--border);
	}

	.wide {
		display: grid;
		grid-auto-columns: minmax(0, 1fr);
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
		white-space: nowrap;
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
