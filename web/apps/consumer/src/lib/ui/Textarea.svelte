<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLTextareaAttributes } from 'svelte/elements';
	import { m } from '#lib/paraglide/messages.js';
	import Field from './Field.svelte';

	interface Props extends Omit<HTMLTextareaAttributes, 'value' | 'class' | 'children' | 'id'> {
		label: string;
		value?: string;
		description?: string;
		error?: string;
		hideLabel?: boolean;
		optional?: boolean;
		/** Language of the label when it differs from the UI's (a booking portal's Italian field). */
		labelLang?: string;
		id?: string;
		/** Minimum visible lines; the field grows with its content up to `maxRows`. */
		rows?: number;
		maxRows?: number;
		/** Right side of the label row; a character counter stands there with `maxlength`. */
		aside?: Snippet;
	}

	let {
		label,
		value = $bindable(''),
		description,
		error,
		hideLabel,
		optional,
		labelLang,
		id,
		rows = 3,
		maxRows = 12,
		maxlength,
		aside: beside,
		...rest
	}: Props = $props();
</script>

<Field {label} {labelLang} {description} {error} {hideLabel} {optional} {id}>
	{#snippet aside()}
		{@render beside?.()}
		{#if maxlength}
			<span aria-hidden="true">{m.ui_char_count({ count: value.length, max: maxlength })}</span>
		{/if}
	{/snippet}
	{#snippet children(field)}
		<textarea
			{...rest}
			id={field.id}
			aria-describedby={field.describedby}
			aria-invalid={field.invalid || undefined}
			class={{ invalid: field.invalid }}
			style:--rows={rows}
			style:--max-rows={maxRows}
			{maxlength}
			bind:value
		></textarea>
	{/snippet}
</Field>

<style>
	textarea {
		inline-size: 100%;
		min-block-size: calc(var(--rows) * 1lh + 20px);
		max-block-size: calc(var(--max-rows) * 1lh + 20px);
		field-sizing: content;
		padding: 10px 12px;
		border: 0;
		border-radius: var(--r-sm);
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--hairline-strong);
		color: var(--text);
		font: var(--type-body);
		resize: vertical;
		transition: box-shadow var(--dur-fast) var(--ease-out);
	}

	/*
	 * Safari 26 lets the field grow but does not keep the line being written in sight as it does: with the
	 * keyboard open that line went behind the keyboard, or behind a bar at the page's foot. On iPhones and
	 * iPads the field keeps its first height and scrolls inside, as it does before Safari 26.2.
	 */
	@supports (-webkit-touch-callout: none) and (field-sizing: content) {
		textarea {
			field-sizing: fixed;
		}
	}

	:global(:where(html[data-pointer='fine'])) textarea {
		font-size: 0.9375rem;
	}

	@media (hover: hover) {
		textarea:hover:not(:disabled) {
			box-shadow: inset 0 0 0 1px var(--border-strong);
			transition-duration: 0s;
		}
	}

	textarea:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -1px;
	}

	.invalid {
		box-shadow: inset 0 0 0 1px var(--danger);
	}
</style>
