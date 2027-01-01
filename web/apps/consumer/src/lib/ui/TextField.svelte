<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import Field, { type FieldControl } from './Field.svelte';
	import type { Icon } from './types.ts';

	interface Props extends Omit<
		HTMLInputAttributes,
		'value' | 'size' | 'class' | 'children' | 'id'
	> {
		label: string;
		value?: string;
		description?: string;
		error?: string;
		/** Invalid without a message of its own: the one shown on a related field covers it. */
		invalid?: boolean;
		hideLabel?: boolean;
		optional?: boolean;
		/** Language of the label when it differs from the UI's (a booking portal's Italian field). */
		labelLang?: string;
		/** Leading glyph inside the field. */
		icon?: Icon;
		/** Inside the field on the right: a unit, an icon button. */
		trailing?: Snippet;
		/** Right side of the label row. */
		aside?: Snippet;
		/**
		 * What comes after the typed text and goes without saying (the ending of an address): drawn only
		 * where it leaves the field room for a few characters.
		 */
		ending?: Snippet;
		id?: string;
		/** The input element, for focusing it from outside. */
		input?: HTMLInputElement;
	}

	let {
		label,
		value = $bindable(''),
		description,
		error,
		invalid = false,
		hideLabel,
		optional,
		labelLang,
		icon: Glyph,
		trailing,
		aside,
		ending,
		id,
		input = $bindable(),
		'aria-describedby': describedby,
		...rest
	}: Props = $props();
</script>

{#snippet control(field: FieldControl)}
	<input
		{...rest}
		bind:this={input}
		bind:value
		id={field.id}
		aria-describedby={[field.describedby, describedby].filter(Boolean).join(' ') || undefined}
		aria-invalid={field.invalid || invalid || undefined}
	/>
{/snippet}

<Field {label} {labelLang} {description} {error} {hideLabel} {optional} {aside} {id}>
	{#snippet children(field)}
		<div class={['box', { invalid: field.invalid || invalid, disabled: rest.disabled }]}>
			{#if Glyph}<span class="glyph"><Glyph aria-hidden="true" /></span>{/if}
			{#if ending}
				<span class="typed">
					{@render control(field)}
					<span class="ending">{@render ending()}</span>
				</span>
			{:else}
				{@render control(field)}
			{/if}
			{#if trailing}<span class="trailing">{@render trailing()}</span>{/if}
		</div>
	{/snippet}
</Field>

<style>
	.box {
		display: flex;
		align-items: center;
		gap: 8px;
		min-block-size: var(--control-h);
		padding-inline: 12px;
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

	/* No intrinsic width (20 characters by default): in a narrow grid column the field fits the column. */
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

	/*
	 * One line high: an ending that would leave the text less than 8 characters goes to a second line,
	 * out of sight, and the text has the whole field. By the room alone, never by what is typed.
	 * Painted no further, not `overflow: hidden`: that still scrolls to the ending when asked, the text gone.
	 */
	.typed {
		flex: 1;
		display: flex;
		flex-wrap: wrap;
		align-content: flex-start;
		gap: 8px;
		min-inline-size: 0;
		block-size: var(--control-h);
		contain: paint;
	}

	.typed input {
		flex: 1 1 8ch;
	}

	.ending {
		display: flex;
		align-items: center;
		block-size: var(--control-h);
		margin-inline-end: -6px;
		color: var(--text-muted);
	}

	input:focus-visible {
		outline: none;
	}

	/*
	 * On iPhones and iPads a date looks like a button: its value centred, and on iOS 18 in the accent
	 * colour, too dark to read in the dark theme. Here it reads like the fields around it. Only there:
	 * elsewhere the native look may hold the sign that a calendar opens.
	 */
	@supports (-webkit-touch-callout: none) {
		input[type='date'] {
			-webkit-appearance: none;
			appearance: none;
		}

		input::-webkit-date-and-time-value {
			text-align: start;
		}
	}

	:global(:where(html[data-pointer='fine'])) input {
		font-size: 0.9375rem;
	}

	.glyph {
		display: grid;
		color: var(--text-muted);
	}

	.glyph :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	.trailing {
		display: flex;
		align-items: center;
		gap: 4px;
		margin-inline-end: -6px;
		color: var(--text-muted);
	}
</style>
