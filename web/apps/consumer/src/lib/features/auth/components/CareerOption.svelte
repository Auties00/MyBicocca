<script lang="ts">
	import IconCheck from '~icons/ph/check-bold';
	import type { Career } from '#lib/data/account.ts';
	import StatusChip from '#lib/ui/StatusChip.svelte';
	import { careerView } from '../careerLabels.ts';

	interface Props {
		career: Career;
		checked: boolean;
		onchange: (checked: boolean) => void;
	}

	let { career, checked, onchange }: Props = $props();

	const id = $props.id();
	const view = $derived(careerView(career));
	const programme = $derived(Boolean(view.degree || view.code));
</script>

<label class={['option', { checked, ended: view.ended }]}>
	<!-- Named by the programme, described by the rest, so the choice is read before its details. -->
	<input
		class="input"
		type="checkbox"
		value={view.id}
		{checked}
		aria-labelledby="{id}-title {id}-programme"
		aria-describedby="{id}-status {id}-facts"
		onchange={(event) => onchange(event.currentTarget.checked)}
	/>
	<span class="box" aria-hidden="true"><IconCheck /></span>
	<span class={['head', { bare: !programme }]}>
		{#if programme}
			<span class="programme" id="{id}-programme">
				{#if view.degree}<span>{view.degree}</span>{/if}
				{#if view.code}<span translate="no">{view.code}</span>{/if}
			</span>
		{/if}
		<span class="status" id="{id}-status">
			<StatusChip
				status={view.status.tone}
				label={view.status.label}
				icon={view.status.icon}
				size="sm"
			/>
		</span>
		<span class="title" id="{id}-title" lang="it">{view.title}</span>
	</span>
	{#if view.facts.length > 0}
		<span class="facts" id="{id}-facts">
			{#each view.facts as fact (fact.label)}
				<span class="fact">
					<span class="term">{fact.label}</span>
					<span class={['value', { code: fact.code }]} translate={fact.code ? 'no' : undefined}>
						{fact.value}
					</span>
				</span>
			{/each}
		</span>
	{/if}
</label>

<style>
	.option {
		position: relative;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 12px;
		padding: 14px 16px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: inset 0 0 0 1px var(--border);
		container-type: inline-size;
		cursor: pointer;
		transition:
			background-color var(--dur-fast) var(--ease-out),
			transform var(--dur-spring) var(--spring-pop);
	}

	@media (hover: hover) {
		.option:not(.checked):hover {
			background: var(--surface-hover);
			transition-duration: 0s, var(--dur-spring);
		}
	}

	.option:active {
		transform: scale(0.985);
	}

	.checked {
		background: var(--container);
		color: var(--on-container);
		box-shadow: inset 0 0 0 1.5px var(--accent);
	}

	.option:has(.input:focus-visible) {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	/* Chrome before 105 and Firefox before 121 have no :has(): the ring on a layer over the card. */
	@supports not selector(:has(*)) {
		.input:focus-visible + .box::after {
			content: '';
			position: absolute;
			inset: 0;
			border-radius: var(--r-lg);
			outline: 2px solid var(--focus);
			outline-offset: 2px;
			pointer-events: none;
		}
	}

	.option:has(.input:disabled) {
		cursor: default;
	}

	/*
	 * The checkbox covers the card, so a card reached with the keyboard scrolls fully into view,
	 * clear of the sticky Continue bar below.
	 */
	.input {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		margin: 0;
		opacity: 0;
		cursor: inherit;
		scroll-margin-block: 16px calc(88px + var(--safe-bottom));
	}

	/* The kit's checkbox, as Checkbox draws it. */
	.box {
		display: grid;
		place-items: center;
		inline-size: 22px;
		block-size: 22px;
		border-radius: 7px;
		background: var(--surface);
		box-shadow: inset 0 0 0 1.5px var(--border-strong);
		color: var(--on-accent);
	}

	.box :global(svg) {
		inline-size: 14px;
		block-size: 14px;
		opacity: 0;
		transform: scale(0.5);
		transition:
			opacity var(--dur-fast) var(--ease-out),
			transform var(--dur-spring) var(--spring-pop);
	}

	.checked .box {
		background: var(--accent);
		box-shadow: none;
	}

	.checked .box :global(svg) {
		opacity: 1;
		transform: scale(1);
	}

	/* The programme line and the chip share a row; the name runs the full width under them. */
	.head {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas:
			'programme status'
			'title title';
		align-items: start;
		gap: 2px 8px;
		min-inline-size: 0;
	}

	.head.bare {
		grid-template-areas: 'title status';
	}

	/* Centred on the chip's height while it fits on one line. */
	.programme {
		grid-area: programme;
		align-self: center;
		display: flex;
		flex-wrap: wrap;
		column-gap: 10px;
		overflow: clip;
		color: var(--text-muted);
		font: var(--type-meta);
		letter-spacing: var(--track-meta);
	}

	.programme > span {
		position: relative;
	}

	/* The dot sits in the gap before the code: wrapped to a new line, it falls outside and is clipped. */
	.programme > span + span::before {
		content: '·';
		position: absolute;
		inset-inline-start: -10px;
		inline-size: 10px;
		text-align: center;
	}

	.status {
		grid-area: status;
		display: flex;
	}

	.title {
		grid-area: title;
		display: -webkit-box;
		overflow: hidden;
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow-wrap: anywhere;
	}

	.facts {
		grid-column: 2;
		display: flex;
		flex-wrap: wrap;
		gap: 8px 20px;
		padding-block-start: 12px;
		box-shadow: inset 0 1px 0 var(--hairline);
	}

	/* A phone's card: the facts take the room under the radio to stay on one line. */
	@container (width < 330px) {
		.facts {
			grid-column: 1 / -1;
		}
	}

	/* The narrowest phones: two tidy columns instead of a stray fact on its own line. */
	@container (width < 280px) {
		.facts {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	.fact {
		display: grid;
		gap: 1px;
	}

	.term {
		color: var(--text-muted);
		font: var(--type-label);
		letter-spacing: 0.01em;
	}

	.value {
		font: var(--type-ui);
		font-variant-numeric: tabular-nums;
	}

	.code {
		font-variant-numeric: tabular-nums slashed-zero;
		letter-spacing: 0.02em;
	}

	.checked :is(.programme, .term) {
		color: color-mix(in oklch, var(--on-container) 80%, transparent);
	}

	.checked .facts {
		box-shadow: inset 0 1px 0 color-mix(in oklch, var(--on-container) 14%, transparent);
	}

	/* Ended careers recede by colour, not opacity, so their text keeps its contrast. */
	.ended:not(.checked) .title {
		color: var(--text-muted);
	}

	@media (prefers-reduced-motion: reduce) {
		.option:active {
			transform: none;
		}
	}
</style>
