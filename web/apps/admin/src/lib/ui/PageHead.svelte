<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import type { SvelteHTMLElements } from 'svelte/elements';
	import { resolve } from '$app/paths';
	import IconBack from '~icons/material-symbols/arrow-back';
	import IconCrash from '~icons/material-symbols/bolt-outline';
	import Button from './Button.svelte';
	import type { Figure } from './figure.ts';
	import Frame from './Frame.svelte';
	import type { LookName } from './looks.ts';
	import Self from './PageHead.svelte';
	import Rolling from './Rolling.svelte';
	import ShapeBadge from './ShapeBadge.svelte';
	import type { ShapeName } from './shapes.ts';

	interface Props {
		/** The same as of the card that opens the page, which turns into this. */
		look: LookName;
		title: string;
		/** The Lab's own name is the first heading there. */
		level?: 1 | 2;
		/** What the page is for, in a sentence. */
		about?: string | Snippet;
		icon: Component<SvelteHTMLElements['svg']>;
		shape: ShapeName;
		/** The page this one belongs to. */
		back?: { page: '/(site)/app'; text: string };
		/** What matters most of it; the first is the largest. Null keeps their place while they load. */
		figures?: readonly Figure[] | null;
		/** What the figures and the page below are limited to. */
		filter?: Snippet;
		/** On the right: buttons. */
		aside?: Snippet;
	}

	/** The top of a page: what it is, and how that is right now. */
	let {
		look,
		title,
		level = 1,
		about,
		icon,
		shape,
		back,
		figures = [],
		filter,
		aside
	}: Props = $props();

	const id = $props.id();
</script>

<Frame {look} aria-labelledby={id} data-page-head>
	<div class={['head', { behind: back }]}>
		{#if back}
			<a class="back" href={resolve(back.page)}><IconBack aria-hidden="true" /> {back.text}</a>
		{/if}
		<span class={['emblem', look]}><ShapeBadge {shape} {icon} size={64} /></span>
		<div class="words">
			<svelte:element this={`h${level}`} {id} class="title">{title}</svelte:element>
			{#if about}
				<p>
					{#if typeof about === 'string'}{about}{:else}{@render about()}{/if}
				</p>
			{/if}
		</div>
		{#if aside}<div class="aside">{@render aside()}</div>{/if}
	</div>
	{#if !figures || figures.length > 0 || filter}
		<div class="told">
			<ul role="list" class={{ waiting: !figures }}>
				{#each figures ?? [] as { value, text, color, words }, i (i)}
					<li class={{ words }}>
						<b class="figures" style:color><Rolling text={value} /></b>
						{text}
					</li>
				{/each}
			</ul>
			{#if filter}<div class="filter">{@render filter()}</div>{/if}
		</div>
	{/if}
</Frame>

{#snippet preview()}
	<div style="display: grid; gap: 16px; max-inline-size: 1080px">
		{#snippet again()}<Button>Check again</Button>{/snippet}
		<Self
			look="fair"
			title="Crashes"
			about="What broke in the last 7 days."
			icon={IconCrash}
			shape="cookie4"
			back={{ page: '/(site)/app', text: 'App' }}
			figures={[
				{ value: '99.21%', text: 'of Android installs had no crash', color: 'var(--figure-fair)' },
				{ value: '2', text: 'new or back' }
			]}
			aside={again}
		/>
		<Self look="activity" title="Activity" about="Who did what." icon={IconCrash} shape="cookie9" />
	</div>
{/snippet}

<style>
	.head {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px 20px;
		padding: 4px;
	}

	.back {
		display: inline-flex;
		grid-column: 1 / -1;
		justify-self: start;
		align-items: center;
		gap: 6px;
		min-block-size: 32px;
		margin: -4px 0 0 -6px;
		padding-inline: 10px 14px;
		border-radius: 16px;
		color: var(--text-muted);
		font: var(--type-ui-strong);
		text-decoration: none;
		transition:
			border-radius var(--spatial-fast),
			background-color var(--effects-fast),
			color var(--effects-fast);
	}

	.back:hover {
		background: color-mix(in srgb, var(--on-container) 9%, transparent);
		color: var(--text);
	}

	.back:active {
		border-radius: 8px;
	}

	.back > :global(svg) {
		inline-size: 20px;
		block-size: 20px;
	}

	.emblem {
		--icon: 30px;
		--shape: color-mix(in srgb, var(--on-container) 12%, transparent);
		--ink: var(--on-container);
		display: grid;
	}

	.emblem.good {
		--shape: #15462b;
		--ink: var(--success);
	}

	.emblem.fair {
		--shape: #55410f;
		--ink: var(--figure-fair);
	}

	.emblem.bad {
		--shape: #5e2210;
		--ink: var(--danger);
	}

	.emblem.message {
		--shape: var(--container);
	}

	.title {
		color: var(--text);
		font: var(--type-display);
		letter-spacing: -0.01em;
		overflow-wrap: anywhere;
	}

	p {
		max-inline-size: 66ch;
		margin-block-start: 2px;
		font: var(--type-ui);
		text-wrap: pretty;
	}

	.words :global(a) {
		color: var(--text);
		text-underline-offset: 3px;
	}

	.aside {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: end;
		gap: 8px 12px;
		font: var(--type-ui);
	}

	.told {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px 28px;
		padding: 0 4px 2px 88px;
	}

	ul {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 28px;
		font: var(--type-ui);
	}

	ul.waiting {
		min-block-size: 52px;
	}

	li > b {
		margin-inline-end: 3px;
		font: 700 1.25rem / 1.6 var(--font-ui);
	}

	li:first-child > b {
		font: 700 2.75rem / 1.1818 var(--font-ui);
		letter-spacing: -0.02em;
	}

	li.words > b {
		display: block;
		font: var(--type-title-m);
		letter-spacing: normal;
		overflow-wrap: anywhere;
	}

	@media (max-width: 760px) {
		.head {
			grid-template-columns: auto minmax(0, 1fr) auto;
			gap: 10px 14px;
			padding: 0;
		}

		.emblem {
			scale: 0.75;
			margin: -8px;
		}

		/* The title beside the shape, and the rest as wide as the card. */
		.words {
			display: contents;
		}

		.title {
			align-self: center;
		}

		p {
			grid-column: 1 / -1;
			margin-block-start: 0;
		}

		.title {
			font: var(--type-title-l);
		}

		.aside {
			grid-column: 1 / -1;
			justify-content: start;
		}

		/* On the line of the way back, or beside the title without saying when. */
		.behind > .aside,
		.aside:has(:global(.checked)) {
			grid-area: 1 / 3;
		}

		.behind > .back {
			grid-column: 1 / 3;
		}

		.behind .title {
			grid-column: 2 / -1;
		}

		.head:not(.behind) :global(.checked) {
			display: none;
		}

		.told {
			padding-inline: 0;
		}
	}
</style>
