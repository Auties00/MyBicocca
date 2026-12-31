<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import IconDown from '~icons/material-symbols/arrow-drop-down';
	import type { FieldSpec } from './field.ts';
	import Self from './Field.svelte';

	interface Props {
		spec: FieldSpec;
		value: unknown;
		readonly?: boolean;
		/** Changed here, but not saved yet. */
		waiting?: boolean;
		/** Called with a valid new value once the person is done typing; null clears the field. */
		onchange: (value: unknown) => void;
	}

	let { spec, value, readonly = false, waiting = false, onchange }: Props = $props();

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

{#snippet note()}
	{#if waiting}<span class="waiting">not saved<span class="yet">&nbsp;yet</span></span>{/if}
{/snippet}

{#if spec.type === 'check'}
	<label class="check">
		<input
			type="checkbox"
			checked={value === true}
			disabled={readonly}
			onchange={(e) => onchange(e.currentTarget.checked)}
		/>
		{spec.label}
		{@render note()}
	</label>
{:else}
	<div class={['field', { unsaved: waiting }]}>
		<div class="about"><label for={id}>{spec.label}</label>{@render note()}</div>
		{#if spec.type === 'choice'}
			<div class="box">
				<select {id} disabled={readonly} onchange={(e) => change(e.currentTarget)}>
					{#if !spec.required}<option value="" selected={!shown}>None</option>{/if}
					{#each spec.options ?? [] as [key, name] (key)}
						<option value={key} selected={key === shown}>{name}</option>
					{/each}
					{#if shown && !spec.options?.some(([key]) => key === shown)}
						<option value={shown} selected>{shown}</option>
					{/if}
				</select>
				{#if !readonly}<IconDown class="arrow" aria-hidden="true" />{/if}
			</div>
		{:else if spec.type === 'long' || spec.type === 'list'}
			<textarea
				{id}
				rows={readonly ? 1 : 2}
				{readonly}
				value={readonly ? shown || '—' : shown}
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
					value={readonly ? shown || '—' : shown}
					autocomplete="off"
					spellcheck="false"
					aria-invalid={error ? true : undefined}
					aria-describedby={error ? `${id}-error` : undefined}
					onchange={(e) => change(e.currentTarget)}
					onkeydown={keydown}
				/>
				{#if spec.unit && !(readonly && !shown)}<span class="unit">{spec.unit}</span>{/if}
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
		<Self spec={{ label: 'Wall', type: 'text' }} value="north" waiting onchange={() => {}} />
		<div style="inline-size: 104px">
			<Self
				spec={{ label: 'Height', type: 'number', digits: 2, unit: 'm' }}
				value={2.4}
				waiting
				onchange={() => {}}
			/>
		</div>
	</div>
{/snippet}

<style>
	.field {
		display: grid;
		gap: 4px;
		min-inline-size: 0;
		container-type: inline-size;
	}

	.about {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 6px;
		padding-inline: 2px;
		color: var(--text-muted);
		font: var(--type-meta);
		white-space: nowrap;
	}

	.about label {
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.waiting {
		color: var(--text);
		font: var(--type-label);
	}

	@container (max-width: 130px) {
		.yet {
			display: none;
		}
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
		min-block-size: 36px;
		padding: 7px 10px;
		border: 1px solid var(--border-strong);
		border-radius: var(--r-xs);
		background: var(--surface-sunken);
		font: var(--type-ui);
	}

	.unsaved :is(input, select, textarea) {
		border-style: dashed;
		border-color: var(--text);
	}

	select {
		appearance: none;
		padding-inline-end: 28px;
	}

	select option {
		background: var(--surface-raised);
		color: var(--text);
	}

	.box > :global(.arrow) {
		position: absolute;
		inset-inline-end: 6px;
		align-self: center;
		inline-size: 20px;
		block-size: 20px;
		color: var(--text-muted);
		pointer-events: none;
	}

	textarea {
		field-sizing: content;
		max-block-size: 12em;
		resize: vertical;
	}

	.box:has(.unit) input {
		padding-inline-end: 34px;
	}

	.unit {
		position: absolute;
		inset-inline-end: 11px;
		align-self: center;
		color: var(--text-muted);
		font: var(--type-meta);
		pointer-events: none;
	}

	@media (hover: hover) {
		:is(input[type='text'], select, textarea):hover:not(:read-only, :disabled) {
			border-color: var(--text);
		}

		select:hover:not(:disabled) {
			border-color: var(--text);
		}
	}

	/* Only to be read: the value as plain text, without a box that asks to be typed in. */
	:is(input[type='text'], textarea):read-only,
	select:disabled {
		min-block-size: 0;
		padding: 0 2px;
		border-color: transparent;
		background: transparent;
		color: var(--text);
		opacity: 1;
		resize: none;
	}

	.box:has(input:read-only) .unit {
		position: static;
	}

	.box:has(.unit):has(input:read-only) {
		grid-template-columns: auto 1fr;
		align-items: baseline;
		justify-content: start;
	}

	.box:has(.unit) input:read-only {
		field-sizing: content;
		padding-inline-end: 4px;
	}

	:is(input[type='text'], select, textarea):focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -1px;
	}

	[aria-invalid='true'] {
		border-color: var(--danger);
	}

	.error {
		padding-inline: 2px;
		color: var(--danger);
		font: var(--type-meta);
	}

	.check {
		display: flex;
		align-items: center;
		gap: 10px;
		min-block-size: 32px;
		font: var(--type-ui);
	}

	.check .waiting {
		margin-inline-start: auto;
	}

	.check input {
		inline-size: 18px;
		block-size: 18px;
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
