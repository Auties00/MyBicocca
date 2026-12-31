<script lang="ts" generics="T extends string">
	import { haptics } from './haptics.svelte.ts';
	import type { SegmentedOption } from './types.ts';

	interface Props {
		options: readonly SegmentedOption<T>[];
		value: T;
		/** Accessible name of the group. */
		label: string;
		size?: 'md' | 'lg';
		/** Stretches to the container width; otherwise segments size to the widest label. */
		full?: boolean;
		/** Also gets the change event, e.g. to start a theme reveal from the chosen segment. */
		onchange?: (value: T, event: Event & { currentTarget: HTMLInputElement }) => void;
	}

	let {
		options,
		value = $bindable(),
		label,
		size = 'md',
		full = false,
		onchange
	}: Props = $props();

	const name = $props.id();
	const index = $derived(
		Math.max(
			0,
			options.findIndex((o) => o.value === value)
		)
	);
	const hasCaption = $derived(options.some((o) => o.caption));
</script>

<div
	class={['segmented', size, { full, captioned: hasCaption }]}
	role="radiogroup"
	aria-label={label}
	style:--count={options.length}
	style:--index={index}
>
	<span class="thumb" aria-hidden="true"></span>
	{#each options as option (option.value)}
		<label class={['segment', { selected: option.value === value }]}>
			<input
				class="over-label"
				type="radio"
				{name}
				value={option.value}
				checked={option.value === value}
				disabled={option.disabled}
				onchange={(event) => {
					value = option.value;
					haptics.tap();
					onchange?.(option.value, event);
				}}
			/>
			{#if option.caption}<span class="caption">{option.caption}</span>{/if}
			<span class="label">
				{#if option.icon}<option.icon aria-hidden="true" />{/if}
				{option.label}
			</span>
		</label>
	{/each}
</div>

<style>
	.segmented {
		--pad: 4px;
		--h: var(--control-h);
		position: relative;
		display: inline-grid;
		grid-template-columns: repeat(var(--count), minmax(0, 1fr));
		grid-auto-flow: column;
		padding: var(--pad);
		border-radius: var(--r-pill);
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1px var(--hairline);
		isolation: isolate;
	}

	.segmented:not(.full) {
		justify-self: start;
	}

	.full {
		display: grid;
		inline-size: 100%;
	}

	.lg {
		--h: var(--control-h-lg);
		--pad: 5px;
	}

	.captioned {
		--h: 52px;
	}

	.thumb {
		position: absolute;
		inset-block: var(--pad);
		inset-inline-start: var(--pad);
		inline-size: calc((100% - 2 * var(--pad)) / var(--count));
		border-radius: var(--r-pill);
		background: var(--container);
		box-shadow: var(--inner-light);
		transform: translateX(calc(var(--index) * 100%));
		transition: transform var(--dur-spring) var(--spring-standard);
		z-index: -1;
	}

	.segment {
		position: relative;
		isolation: isolate;
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 2px;
		min-block-size: calc(var(--h) - 2 * var(--pad));
		padding-inline: 14px;
		border-radius: var(--r-pill);
		color: var(--text-muted);
		font: var(--type-ui-strong);
		white-space: nowrap;
		cursor: pointer;
		user-select: none;
		touch-action: manipulation;
		transition: color var(--dur-fast) var(--ease-out);
	}

	.segment input {
		--out: min(0px, calc((var(--h) - 2 * var(--pad) - var(--hit-min)) / 2));
		inset-block: var(--out);
		block-size: calc(100% - 2 * var(--out));
	}

	.label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.label :global(svg) {
		inline-size: var(--icon-sm);
		block-size: var(--icon-sm);
	}

	.caption {
		font: var(--type-overline);
		font-size: 0.6875rem;
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	@media (hover: hover) {
		.segment:hover {
			color: var(--text);
			transition-duration: 0s;
		}
	}

	.selected,
	.selected:hover {
		color: var(--on-container);
	}

	.segment:has(:focus-visible) {
		outline: 2px solid var(--focus);
		outline-offset: 0;
	}

	/* Chrome before 105 and Firefox before 121 have no :has(): the input itself draws the ring. */
	@supports not selector(:has(*)) {
		.segment input:focus-visible {
			--out: 0px;
			border: 0;
			border-radius: inherit;
			appearance: none;
			background: none;
			opacity: 1;
			outline: 2px solid var(--focus);
			outline-offset: 0;
		}
	}

	.segment:has(:disabled) {
		opacity: 0.4;
		cursor: not-allowed;
	}

	/*
	 * The calendar's views: "September", the longest month and 5.3 times as wide as its letters are
	 * high, and "Settimana" over it, 6.5 times, stand whole in a third of the row, however far the page
	 * is zoomed.
	 */
	.captioned .segment,
	:global(html[data-large-text]) .captioned .segment {
		font-size: min(0.875rem, calc((100vw - 66px) / 16));
	}

	.captioned .caption {
		font-size: min(0.6875rem, calc((100vw - 42px) / 20.7));
	}

	:global(html[data-large-text]) .captioned .segment {
		padding-inline: 3px;
	}

	/* Never under 11px for that alone: a phone 300 px wide in an app's own web view showed them at 10.8. */
	:global(html[data-large-text]) .captioned .caption {
		font-size: min(0.6875rem, max(11px, 3.6vw), calc((100vw - 42px) / 20.7));
	}

	/* The segment's own padding would break "Settimana", which fits its third without it. */
	@media (width < 240px) {
		:global(html[data-large-text]) .captioned .caption {
			white-space: nowrap;
		}
	}

	/* The segments share a row of a fixed width: less room beside their labels, and a second line. */
	:global(html[data-large-text]) .segment {
		font-size: min(0.875rem, 6vw, calc(21vw / var(--count)));
		padding: 4px 6px;
		white-space: normal;
		text-align: center;
	}

	:global(html[data-large-text]) .caption {
		font-size: min(0.6875rem, 3.6vw);
		letter-spacing: 0;
	}

	/*
	 * On a zoomed page the choices stand one under the other: side by side their names ran into each
	 * other. The calendar's views have their own sizes.
	 */
	@media (width < 200px) {
		.segmented:not(.captioned) {
			grid-template-columns: minmax(0, 1fr);
			grid-auto-flow: row;
			grid-auto-rows: 1fr;
			border-radius: var(--r-lg);
		}

		/* Each choice answers in its own row alone. */
		.segmented:not(.captioned) .segment input {
			--out: 0px;
		}

		.segmented:not(.captioned) .thumb {
			inset-block: var(--pad) auto;
			inline-size: calc(100% - 2 * var(--pad));
			block-size: calc((100% - 2 * var(--pad)) / var(--count));
			border-radius: var(--r-md);
			transform: translateY(calc(var(--index) * 100%));
		}

		/* A row each: how many there are no longer limits the size of their names. */
		:global(html[data-large-text]) .segmented:not(.captioned) .segment {
			font-size: min(0.875rem, 6vw);
		}
	}
</style>
