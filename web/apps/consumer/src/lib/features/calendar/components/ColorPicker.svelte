<script lang="ts">
	import IconCheck from '~icons/ph/check-bold';
	import { colorKeys, colorKeySwatch, type ColorKey } from '#lib/features/calendars/colors.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { type Swatch } from '../palette.ts';

	interface Props {
		label: string;
		value: ColorKey | null;
		/**
		 * The choice of no colour of its own, first: how the calendar looks without one. A null
		 * swatch stands for the colours of the courses.
		 */
		none?: { label: string; swatch: Swatch | null };
		onchange?: (value: ColorKey | null) => void;
	}

	let { label, value = $bindable(), none, onchange }: Props = $props();

	const name = $props.id();

	const names: Record<ColorKey, () => string> = {
		orange: m.calendars_color_orange,
		amber: m.calendars_color_amber,
		yellow: m.calendars_color_yellow,
		lime: m.calendars_color_lime,
		green: m.calendars_color_green,
		teal: m.calendars_color_teal,
		cyan: m.calendars_color_cyan,
		sky: m.calendars_color_sky,
		blue: m.calendars_color_blue,
		indigo: m.calendars_color_indigo,
		violet: m.calendars_color_violet,
		purple: m.calendars_color_purple,
		fuchsia: m.calendars_color_fuchsia,
		pink: m.calendars_color_pink,
		stone: m.calendars_color_stone,
		zinc: m.calendars_color_zinc
	};

	const options = $derived([
		...(none ? [{ key: null, label: none.label, swatch: none.swatch }] : []),
		...colorKeys.map((key) => ({ key, label: names[key](), swatch: colorKeySwatch(key) }))
	]);

	const chosen = $derived(options.find((option) => option.key === value)?.label ?? '');

	function pick(key: ColorKey | null) {
		value = key;
		onchange?.(key);
	}
</script>

<fieldset class="picker">
	<legend class="legend">{label}</legend>
	<div class="options">
		{#each options as option (option.key)}
			<label
				class={['option', 'calendar-swatch', { course: option.swatch === null }]}
				style:--sw-h={option.swatch?.hue}
				style:--sw-c={option.swatch?.chroma}
			>
				<input
					class="input"
					type="radio"
					{name}
					value={option.key ?? ''}
					aria-label={option.label}
					checked={value === option.key}
					onchange={() => pick(option.key)}
				/>
				<span class="dot" aria-hidden="true"><IconCheck /></span>
			</label>
		{/each}
	</div>
	<p class="chosen" aria-hidden="true">{chosen}</p>
</fieldset>

<style>
	.picker {
		display: grid;
		gap: 10px;
		min-inline-size: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}

	.legend {
		margin-block-end: 10px;
		padding: 0;
		font: var(--type-ui-strong);
	}

	/* Sixteen colours and the default: two even rows on a phone. */
	.options {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.option {
		position: relative;
		display: grid;
		inline-size: 32px;
		block-size: 32px;
		cursor: pointer;
	}

	.input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.dot {
		display: grid;
		place-items: center;
		border-radius: var(--r-pill);
		background: var(--sw-accent);
		color: var(--sw-container);
		transition: transform var(--dur-spring) var(--spring-pop);
	}

	.course .dot {
		background: light-dark(var(--g5), var(--g6));
		box-shadow: inset 0 0 0 1px var(--hairline-strong);
		color: var(--text);
	}

	.dot :global(svg) {
		inline-size: 16px;
		block-size: 16px;
		opacity: 0;
		transform: scale(0.5);
		transition:
			opacity var(--dur-fast) var(--ease-out),
			transform var(--dur-spring) var(--spring-pop);
	}

	.input:checked + .dot {
		box-shadow:
			0 0 0 2px var(--surface-raised),
			0 0 0 4px var(--sw-accent);
	}

	.course .input:checked + .dot {
		box-shadow:
			inset 0 0 0 1px var(--hairline-strong),
			0 0 0 2px var(--surface-raised),
			0 0 0 4px var(--text-muted);
	}

	.input:checked + .dot :global(svg) {
		opacity: 1;
		transform: none;
	}

	.input:active + .dot {
		transform: scale(0.9);
		transition-duration: var(--dur-instant);
	}

	.input:focus-visible + .dot {
		outline: 2px solid var(--focus);
		outline-offset: 5px;
	}

	.chosen {
		min-block-size: 1lh;
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
