<script lang="ts" module>
	import type { Icon } from './types.ts';

	export interface Fact {
		label: string;
		value: string;
		icon?: Icon;
		/** Codes and identifiers (matricola, IUV): tabular figures, slashed zero, never translated. */
		code?: boolean;
		/** Language of the value when it differs from the UI's (Esse3's Italian descriptions). */
		lang?: string;
	}
</script>

<script lang="ts" generics="T extends Fact">
	import type { Snippet } from 'svelte';

	interface Props {
		/** Facts; extra fields on them reach the `value` snippet. */
		items: readonly T[];
		/** Accessible name of the list when no heading precedes it. */
		label?: string;
		/**
		 * On a phone a fact is one line, its label at the start and its value at the end; a value too
		 * long for that goes under its label. For many short values. Facts with an icon keep their form.
		 */
		lines?: boolean;
		/** Draws a fact's value, e.g. a code with a copy button; the text is drawn without it. */
		value?: Snippet<[T]>;
	}

	let { items, label, lines = false, value }: Props = $props();

	/* Two and four share rows of two at any width: three to a row would leave cells empty. */
	const pairs = $derived(items.length === 2 || items.length === 4);
	/* Three alone share one row sooner than a longer table takes a third column. */
	const three = $derived(items.length === 3);
</script>

<div class="wrap">
	<dl class={['facts', { pairs, three, lines }]} aria-label={label}>
		{#each items as fact (fact.label)}
			<div class={['fact', { 'with-icon': !!fact.icon }]}>
				<dt class="term">
					{#if fact.icon}<span class="icon"><fact.icon aria-hidden="true" /></span>{/if}
					<span class="label">{fact.label}</span>
				</dt>
				<dd
					class={['value', { code: fact.code }]}
					translate={fact.code ? 'no' : undefined}
					lang={fact.lang}
				>
					{#if value}{@render value(fact)}{:else}{fact.value}{/if}
				</dd>
			</div>
		{/each}
	</dl>
</div>

<style>
	.wrap {
		container-type: inline-size;
	}

	/* One card; cells are divided by hairlines drawn to their right and bottom, clipped at the edges. */
	.facts {
		display: grid;
		grid-template-columns: 1fr;
		margin: 0;
		border-radius: var(--r-lg);
		background: var(--row-fill, var(--surface));
		box-shadow: var(--elev-1), var(--inner-light);
		overflow: hidden;
	}

	@container (width >= 440px) {
		.facts {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		/* The last fact takes the cells left in its row. */
		.fact:last-child:nth-child(odd) {
			grid-column: 1 / -1;
		}
	}

	@container (width >= 660px) {
		.facts.three {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}

		.facts.three .fact:last-child {
			grid-column: auto;
		}
	}

	@container (width >= 760px) {
		.facts:not(.pairs) {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}

		.facts:not(.pairs) .fact:last-child {
			grid-column: auto;
		}

		.facts:not(.pairs) .fact:last-child:nth-child(3n + 1) {
			grid-column: 1 / -1;
		}

		.facts:not(.pairs) .fact:last-child:nth-child(3n + 2) {
			grid-column: span 2;
		}
	}

	.fact {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		grid-template-areas:
			'icon label'
			'icon value';
		/* Beside a longer fact, label and value stay on that one's first lines instead of drifting apart. */
		align-content: start;
		align-items: center;
		column-gap: 12px;
		padding: 12px 16px;
		box-shadow:
			1px 0 0 var(--hairline),
			0 1px 0 var(--hairline);
	}

	.term {
		display: contents;
	}

	.with-icon {
		align-content: center;
	}

	.fact:not(.with-icon) {
		grid-template-columns: minmax(0, 1fr);
		grid-template-areas:
			'label'
			'value';
	}

	@container (width < 440px) {
		.lines .fact:not(.with-icon) {
			display: flex;
			flex-wrap: wrap;
			align-items: baseline;
			justify-content: space-between;
			gap: 2px 16px;
			padding-block: 10px;
		}
	}

	.icon {
		grid-area: icon;
		display: grid;
		place-items: center;
		inline-size: 36px;
		block-size: 36px;
		border-radius: 11px;
		background: var(--surface-sunken);
		color: var(--text-muted);
	}

	.icon :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	.label {
		grid-area: label;
		color: var(--text-muted);
		font: var(--type-label);
		letter-spacing: 0.01em;
	}

	.value {
		grid-area: value;
		margin: 0;
		font: var(--type-body-strong);
		font-size: 0.9375rem;
		overflow-wrap: anywhere;
	}

	.code {
		font-variant-numeric: tabular-nums slashed-zero;
		letter-spacing: 0.02em;
	}

	/* On a zoomed page the words go under the icon. */
	@container (width < 200px) {
		.fact.with-icon {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas:
				'icon'
				'label'
				'value';
			row-gap: 4px;
		}
	}

	/* Safari 15 and Chrome 91 know no container queries: the same by the window. */
	@supports not (container-type: inline-size) {
		@media (width < 260px) {
			.fact.with-icon {
				grid-template-columns: minmax(0, 1fr);
				grid-template-areas:
					'icon'
					'label'
					'value';
				row-gap: 4px;
			}
		}
	}
</style>
