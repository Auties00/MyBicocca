<script module lang="ts">
	import type { Icon } from '#lib/ui/types.ts';

	export interface FilterOption {
		token: string;
		label: string;
		icon?: Icon;
	}
</script>

<script lang="ts">
	import { on } from 'svelte/events';
	import IconCheck from '~icons/ph/check-bold';

	interface Props {
		options: readonly FilterOption[];
		value: string;
		label: string;
		onchange: (token: string) => void;
	}

	let { options, value, label, onchange }: Props = $props();

	const name = $props.id();
	let bar = $state<HTMLElement>();
	let fadeStart = $state(false);
	let fadeEnd = $state(false);

	function updateFade(element: HTMLElement) {
		const max = element.scrollWidth - element.clientWidth;
		fadeStart = max > 2 && element.scrollLeft > 2;
		fadeEnd = max > 2 && element.scrollLeft < max - 2;
	}

	$effect(() => {
		void options.length;
		if (bar) updateFade(bar);
	});

	/* The chosen chip scrolls into view when the bar overflows (phones, tablets, many careers). */
	function trackBar(element: HTMLElement) {
		const selected = element.querySelector<HTMLElement>('.selected');
		if (selected && element.scrollWidth > element.clientWidth) {
			element.scrollLeft = selected.offsetLeft - element.clientWidth / 2 + selected.offsetWidth / 2;
		}
		const update = () => updateFade(element);
		const observer = new ResizeObserver(update);
		observer.observe(element);
		const offScroll = on(element, 'scroll', update, { passive: true });
		update();
		return () => {
			observer.disconnect();
			offScroll();
		};
	}
</script>

<div
	class={['bar', { 'fade-start': fadeStart, 'fade-end': fadeEnd }]}
	role="radiogroup"
	aria-label={label}
	bind:this={bar}
	{@attach trackBar}
>
	{#each options as option (option.token)}
		{@const selected = option.token === value}
		<label class={['chip', { selected }]}>
			<input
				class="sr-only"
				type="radio"
				{name}
				value={option.token}
				checked={selected}
				onchange={() => onchange(option.token)}
			/>
			{#if selected}
				<span class="glyph check"><IconCheck aria-hidden="true" /></span>
			{:else if option.icon}
				<span class="glyph"><option.icon aria-hidden="true" /></span>
			{/if}
			<span class="text">{option.label}</span>
		</label>
	{/each}
</div>

<style>
	/*
	 * Below 1024 px the chips scroll edge to edge, fading only whichever side overflows; the bar
	 * is sized by the header, never by its chips, so a long row can't widen the page.
	 */
	.bar {
		display: flex;
		gap: 8px;
		contain: inline-size;
		margin-inline: calc(-1 * var(--gutter));
		padding-inline: var(--gutter);
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scroll-padding-inline: var(--gutter);
		scrollbar-width: none;
	}

	.bar.fade-end {
		mask-image: linear-gradient(to right, black calc(100% - var(--gutter) - 16px), transparent);
	}

	.bar.fade-start {
		mask-image: linear-gradient(to right, transparent, black calc(var(--gutter) + 16px));
	}

	.bar.fade-start.fade-end {
		mask-image: linear-gradient(
			to right,
			transparent,
			black calc(var(--gutter) + 16px),
			black calc(100% - var(--gutter) - 16px),
			transparent
		);
	}

	.bar::-webkit-scrollbar {
		display: none;
	}

	@media (width >= 600px) {
		.bar {
			contain: none;
		}
	}

	@media (width >= 1024px) {
		.bar {
			flex-wrap: wrap;
			margin-inline: 0;
			padding-inline: 0;
			overflow: visible;
			mask-image: none;
		}
	}

	.chip {
		--h: 36px;
		position: relative;
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: 6px;
		block-size: var(--h);
		padding-inline: 14px;
		border-radius: var(--r-pill);
		background: var(--surface);
		color: var(--text);
		box-shadow: inset 0 0 0 1px var(--border);
		font: var(--type-ui);
		white-space: nowrap;
		cursor: pointer;
		user-select: none;
		touch-action: manipulation;
		-webkit-tap-highlight-color: transparent;
		transition:
			transform var(--dur-spring) var(--spring-pop),
			background-color var(--dur-fast) var(--ease-out);
	}

	@media (pointer: fine) {
		.chip {
			padding-inline: 12px;
		}
	}

	@media (width >= 600px) {
		.chip {
			--h: var(--control-h);
		}
	}

	@media (600px <= width < 1024px) {
		.bar {
			gap: 6px;
		}

		.chip {
			padding-inline: 10px;
		}
	}

	.chip:has(input:focus-visible) {
		outline: 2px solid var(--focus);
		outline-offset: -2px;
	}

	/* Chrome before 105 and Firefox before 121 have no :has(): the focused input, laid over its label, draws the ring. */
	@supports not selector(:has(*)) {
		.chip input:focus-visible {
			position: absolute;
			inset: 0;
			inline-size: 100%;
			block-size: 100%;
			margin: 0;
			border: 0;
			border-radius: inherit;
			clip-path: none;
			appearance: none;
			background: none;
			opacity: 1;
			outline: 2px solid var(--focus);
			outline-offset: -2px;
			pointer-events: none;
		}
	}

	.glyph {
		display: grid;
	}

	.glyph :global(svg) {
		inline-size: var(--icon-sm);
		block-size: var(--icon-sm);
	}

	.check {
		animation: pop var(--dur-spring) var(--spring-pop);
	}

	.text {
		text-box: trim-both cap alphabetic;
	}

	/* Where the chips wrap, one longer than the row wraps inside: nothing scrolls to its end. */
	@media (width >= 1024px) {
		.chip {
			max-inline-size: 100%;
			block-size: auto;
			min-block-size: var(--h);
			padding-block: 6px;
			border-radius: max(calc(var(--h) / 2), 1.1em);
			white-space: normal;
		}

		.text {
			min-inline-size: 0;
		}

		/* The text is cut to its letters: the padding alone keeps a second line clear of the edge. */
		@supports (text-box: trim-both cap alphabetic) {
			.chip {
				padding-block: 9px;
			}
		}
	}

	.selected {
		padding-inline-start: 10px;
		background: var(--container);
		color: var(--on-container);
		box-shadow: none;
	}

	@media (hover: hover) {
		.chip:hover {
			background: var(--surface-hover);
			transition-duration: var(--dur-spring), 0s;
		}

		.selected:hover {
			background: var(--container-hover);
		}
	}

	.chip:active {
		transform: scale(0.96);
		transition-duration: var(--dur-instant), 0s;
	}

	@keyframes pop {
		from {
			transform: scale(0.4);
			opacity: 0;
		}
	}
</style>
