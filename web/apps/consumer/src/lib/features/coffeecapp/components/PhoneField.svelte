<!--
	A phone number with its country: the country's flag and dialling code lead the field, and pick
	from the native list; a number typed with + or 00 keeps its own prefix (see `normalizePhone`).
-->
<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import IconCaretDown from '~icons/ph/caret-down';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import Field from '#lib/ui/Field.svelte';
	import { ITALY, dialRegion, dialRegionOptions } from '../phone.ts';

	interface Props extends Omit<
		HTMLInputAttributes,
		'value' | 'size' | 'class' | 'children' | 'id' | 'type'
	> {
		label: string;
		value?: string;
		/** ISO code of the chosen country. */
		region?: string;
		description?: string;
		error?: string;
		id?: string;
	}

	let {
		label,
		value = $bindable(''),
		region = $bindable(ITALY.iso),
		description,
		error,
		id,
		disabled,
		'aria-describedby': describedby,
		...rest
	}: Props = $props();

	const options = $derived(dialRegionOptions(getLocale()));
	const current = $derived(dialRegion(region));
</script>

<Field {label} {description} {error} {id}>
	{#snippet children(field)}
		<div class={['box', { invalid: field.invalid, disabled }]}>
			<span class="region">
				<span class="iso" aria-hidden="true">{current.iso}</span>
				<span class="code">+{current.dialCode}</span>
				<IconCaretDown aria-hidden="true" />
				<select
					bind:value={region}
					aria-label={m.coffeecapp_phone_country()}
					disabled={disabled || !!rest.readonly}
				>
					{#each options as option (option.value)}
						<option value={option.value}>{option.label}</option>
					{/each}
				</select>
			</span>
			<input
				{...rest}
				type="tel"
				inputmode="tel"
				autocomplete={rest.autocomplete ?? 'tel-national'}
				bind:value
				{disabled}
				id={field.id}
				aria-describedby={[field.describedby, describedby].filter(Boolean).join(' ') || undefined}
				aria-invalid={field.invalid || undefined}
			/>
		</div>
	{/snippet}
</Field>

<style>
	.box {
		display: flex;
		align-items: center;
		gap: 10px;
		min-block-size: var(--control-h);
		padding-inline: 4px 12px;
		border-radius: var(--r-sm);
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--hairline-strong);
		cursor: text;
		transition: box-shadow var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.box:hover:not(.disabled) {
			box-shadow: inset 0 0 0 1px var(--border-strong);
			transition-duration: 0s;
		}
	}

	.box:focus-within {
		outline: 2px solid var(--focus);
		outline-offset: -1px;
	}

	.invalid,
	.invalid:hover {
		box-shadow: inset 0 0 0 1px var(--danger);
	}

	.disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.region {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		block-size: calc(var(--control-h) - 8px);
		padding-inline: 8px 6px;
		border-radius: calc(var(--r-sm) - 2px);
		color: var(--text);
		font: var(--type-body);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	@media (hover: hover) {
		.region:hover {
			background: var(--state-hover);
		}
	}

	.region :global(svg) {
		inline-size: 12px;
		block-size: 12px;
		color: var(--text-muted);
	}

	.iso {
		color: var(--text-muted);
		font: var(--type-meta);
		letter-spacing: 0.04em;
	}

	/* The native list, invisible over the badge: the platform's own picker, searchable by typing. */
	select {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		opacity: 0;
		cursor: pointer;
		font-size: 16px;
	}

	input {
		flex: 1;
		inline-size: 0;
		min-inline-size: 0;
		block-size: var(--control-h);
		padding: 0;
		border: 0;
		background: none;
		outline: none;
		font: var(--type-body);
	}

	input:focus-visible {
		outline: none;
	}

	:global(:where(html[data-pointer='fine'])) input,
	:global(:where(html[data-pointer='fine'])) .region {
		font-size: 0.9375rem;
	}
</style>
