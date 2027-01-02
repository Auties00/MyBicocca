<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import type { FieldSpec } from './field.ts';
	import Self from './Field.svelte';

	interface Props {
		spec: FieldSpec;
		value: unknown;
		readonly?: boolean;
		/** Called with a valid new value once the person is done typing; null clears the field. */
		onchange: (value: unknown) => void;
	}

	let { spec, value, readonly = false, onchange }: Props = $props();

	const id = $props.id();
	let error = $state<string>();

	const shown = $derived.by(() => {
		if (value === undefined || value === null) return '';
		if (spec.type === 'number') return (value as number).toFixed(spec.digits ?? 0);
		if (spec.type === 'list') return (value as string[]).join('\n');
		return String(value);
	});

	/** Hands on what was typed, then shows it the way it is stored. */
	async function change(input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) {
		const text = input.value.trim();
		error = undefined;
		if (text === shown) return;
		if (!text) {
			if (spec.required) error = `${spec.label} can't be empty`;
			else onchange(null);
		} else if (spec.type === 'number') {
			const n = Number(text.replace(',', '.'));
			if (Number.isFinite(n)) onchange(n);
			else error = `${spec.label} must be a number`;
		} else if (spec.type === 'list') {
			onchange(
				text
					.split('\n')
					.map((l) => l.trim())
					.filter(Boolean)
			);
		} else onchange(text);
		await tick();
		if (!error) input.value = shown;
	}

	function keydown(
		event: KeyboardEvent & { currentTarget: HTMLInputElement | HTMLTextAreaElement }
	) {
		if (event.key === 'Escape') {
			event.currentTarget.value = shown;
			error = undefined;
			event.currentTarget.blur();
			event.stopPropagation();
		}
	}
</script>

{#if spec.type === 'check'}
	<label class="check">
		<input
			type="checkbox"
			checked={value === true}
			disabled={readonly}
			onchange={(e) => onchange(e.currentTarget.checked)}
		/>
		{spec.label}
	</label>
{:else}
	<div class="field">
		<label for={id}>{spec.label}</label>
		{#if spec.type === 'choice'}
			<select {id} disabled={readonly} onchange={(e) => change(e.currentTarget)}>
				{#if !spec.required}<option value="" selected={!shown}>None</option>{/if}
				{#each spec.options ?? [] as [key, name] (key)}
					<option value={key} selected={key === shown}>{name}</option>
				{/each}
				{#if shown && !spec.options?.some(([key]) => key === shown)}
					<option value={shown} selected>{shown}</option>
				{/if}
			</select>
		{:else if spec.type === 'long' || spec.type === 'list'}
			<textarea
				{id}
				rows="2"
				{readonly}
				value={shown}
				aria-invalid={error ? true : undefined}
				onchange={(e) => change(e.currentTarget)}
				onkeydown={keydown}
			></textarea>
		{:else}
			<div class="box">
				<input
					{id}
					type="text"
					inputmode={spec.type === 'number' ? 'decimal' : undefined}
					list={spec.suggestions ? `${id}-list` : undefined}
					{readonly}
					value={shown}
					autocomplete="off"
					spellcheck="false"
					aria-invalid={error ? true : undefined}
					aria-describedby={error ? `${id}-error` : undefined}
					onchange={(e) => change(e.currentTarget)}
					onkeydown={keydown}
				/>
				{#if spec.unit}<span class="unit">{spec.unit}</span>{/if}
				{#if spec.suggestions}
					<datalist id="{id}-list">
						{#each spec.suggestions as s (s)}<option value={s}></option>{/each}
					</datalist>
				{/if}
			</div>
		{/if}
		{#if error}<p id="{id}-error" class="error">{error}</p>{/if}
	</div>
{/if}

{#snippet preview()}
	<div style="display: grid; gap: 12px; inline-size: 280px">
		<Self spec={{ label: 'Label', type: 'text' }} value="B12" onchange={() => {}} />
		<Self
			spec={{ label: 'Height', type: 'number', digits: 2, unit: 'm' }}
			value={2.4}
			onchange={() => {}}
		/>
		<Self
			spec={{ label: 'Status', type: 'choice', required: true, options: [['a', 'Mounted']] }}
			value="a"
			onchange={() => {}}
		/>
		<Self
			spec={{ label: 'Where exactly', type: 'long' }}
			value="Above the door"
			onchange={() => {}}
		/>
		<Self spec={{ label: 'Measured on site', type: 'check' }} value={true} onchange={() => {}} />
		<Self spec={{ label: 'Read only', type: 'text' }} value="B12" readonly onchange={() => {}} />
	</div>
{/snippet}

<style>
	.field {
		display: grid;
		gap: 4px;
		min-inline-size: 0;
	}

	.field > label {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.box {
		position: relative;
		display: grid;
	}

	input[type='text'],
	select,
	textarea {
		inline-size: 100%;
		min-inline-size: 0;
		min-block-size: 32px;
		padding: 5px 8px;
		border: 0;
		border-radius: var(--r-xs);
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--hairline-strong);
		font: var(--type-ui);
		font-variant-numeric: tabular-nums;
	}

	textarea {
		field-sizing: content;
		max-block-size: 12em;
		resize: vertical;
	}

	.box:has(.unit) input {
		padding-inline-end: 32px;
	}

	.unit {
		position: absolute;
		inset-inline-end: 8px;
		align-self: center;
		color: var(--text-muted);
		font: var(--type-meta);
		pointer-events: none;
	}

	@media (hover: hover) {
		:is(input[type='text'], select, textarea):hover:not(:read-only, :disabled) {
			box-shadow: inset 0 0 0 1px var(--border-strong);
		}
	}

	:is(input, textarea):read-only,
	select:disabled {
		background: transparent;
		opacity: 1;
	}

	:is(input[type='text'], select, textarea):focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -1px;
	}

	[aria-invalid='true'] {
		box-shadow: inset 0 0 0 1px var(--danger);
	}

	.error {
		color: var(--danger);
		font: var(--type-meta);
	}

	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		min-block-size: 32px;
		font: var(--type-ui);
	}

	.check input {
		inline-size: 16px;
		block-size: 16px;
	}

	@media (pointer: coarse) {
		input[type='text'],
		select,
		textarea,
		.check {
			min-block-size: 44px;
			font-size: 1rem;
		}
	}
</style>
