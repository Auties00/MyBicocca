<script lang="ts">
	import type { Snippet } from 'svelte';
	import IconCaretDown from '~icons/ph/caret-down';
	import Pieces from '#lib/ui/Pieces.svelte';

	interface Props {
		title: string;
		/** `''` for a title in the teacher's language, whichever that is. */
		titleLang?: string;
		open: boolean;
		children: Snippet;
		/** Where a link lands. */
		id?: string;
		level?: 2 | 3 | 4;
		/** Facts under the title. */
		facts?: readonly string[];
		/** 32 px at the start: a number, an icon. */
		leading?: Snippet;
		/** Before the arrow: a grade, a state. */
		trailing?: Snippet;
		/** Rendered only once near the screen: for sections far down a long page. */
		deferred?: boolean;
	}

	let {
		title,
		titleLang,
		open = $bindable(),
		children,
		id,
		level = 3,
		facts,
		leading,
		trailing,
		deferred = false
	}: Props = $props();

	const uid = $props.id();
</script>

<!-- A section that opens, by itself or in a list: there several stand 2 px apart and share its round ends.
     Its heading holds the button, so heading navigation finds every section. -->
<div class={['section', { open, deferred }]} {id}>
	<svelte:element this={`h${level}`} class="heading">
		<button
			type="button"
			class={['toggle', { led: !!leading }]}
			aria-expanded={open}
			aria-controls="{uid}-body"
			onclick={() => (open = !open)}
		>
			{#if leading}<span class="leading">{@render leading()}</span>{/if}
			<span class="titles">
				<span class="title" lang={titleLang}>{title}</span>
				{#if facts?.length}<span class="facts"><Pieces parts={facts} /></span>{/if}
			</span>
			<span class="end">
				{#if trailing}{@render trailing()}{/if}
				<IconCaretDown class="chevron" aria-hidden="true" />
			</span>
		</button>
	</svelte:element>
	<!-- Closed, the section stays findable: the browser's find opens it on a match. -->
	<div
		class="body"
		id="{uid}-body"
		hidden={open ? undefined : 'until-found'}
		onbeforematch={() => (open = true)}
	>
		<div class="contents">{@render children()}</div>
	</div>
</div>

<style>
	.section {
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	:global(li) > .section {
		border-radius: var(--r-2xs);
	}

	:global(li:first-child) > .section {
		border-start-start-radius: var(--r-lg);
		border-start-end-radius: var(--r-lg);
	}

	:global(li:last-child) > .section {
		border-end-start-radius: var(--r-lg);
		border-end-end-radius: var(--r-lg);
	}

	.deferred {
		content-visibility: auto;
		contain-intrinsic-block-size: auto 76px;
	}

	.heading {
		margin: 0;
		border-radius: inherit;
		font: inherit;
	}

	.toggle {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 14px;
		inline-size: 100%;
		min-block-size: 56px;
		padding: 14px 18px 14px 16px;
		border: 0;
		border-radius: inherit;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
		transition: background-color var(--dur-fast) var(--ease-out);
		touch-action: manipulation;
		-webkit-tap-highlight-color: transparent;
	}

	.led {
		grid-template-columns: 32px minmax(0, 1fr) auto;
	}

	@media (hover: hover) {
		.toggle:hover {
			background: var(--state-hover);
			transition-duration: 0s;
		}
	}

	.toggle:focus-visible {
		outline-offset: -2px;
	}

	.open .toggle {
		border-end-start-radius: var(--r-2xs);
		border-end-end-radius: var(--r-2xs);
	}

	.titles {
		display: grid;
		gap: 2px;
		min-inline-size: 0;
	}

	.title {
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	.facts {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.end {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.end :global(.chevron) {
		flex: none;
		inline-size: var(--icon);
		block-size: var(--icon);
		color: var(--text-muted);
		transition: transform var(--dur-spring) var(--spring-standard);
	}

	.open .end :global(.chevron) {
		transform: rotate(180deg);
	}

	/* Opening, the contents settle in from under the header; closing is instant. */
	.open .contents {
		animation: contents-in var(--dur-base) var(--ease-out);
	}

	@keyframes contents-in {
		from {
			opacity: 0;
			transform: translateY(-6px);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.end :global(.chevron) {
			transition: none;
		}

		.open .contents {
			animation: none;
		}
	}

	/* On a zoomed page the name goes under the section's number. */
	@media (width < 280px) {
		.led .titles {
			grid-area: 2 / 1 / 3 / -1;
		}

		.led .end {
			grid-column: 3;
		}
	}

	/* Nothing opens on paper. */
	@media print {
		.body[hidden] {
			display: block;
			content-visibility: visible;
		}

		.end :global(.chevron) {
			display: none;
		}
	}
</style>
