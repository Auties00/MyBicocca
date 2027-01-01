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
		/** All together as wide as there is room for. */
		wide?: boolean;
	}

	/** One of a few, all in view. */
	let { label, options, value, onchange, wide = false }: Props = $props();

	const id = $props.id();
</script>

<div class={['m-joined', { wide }]} role="radiogroup" aria-label={label}>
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
			<span class="m-joint">{text}</span>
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
	.m-joined {
		inline-size: fit-content;
		max-inline-size: 100%;
	}

	.wide {
		inline-size: auto;
	}

	label {
		position: relative;
		display: grid;
		flex: 1 1 64px;
	}

	.wide > label {
		flex-basis: 0;
	}
</style>
