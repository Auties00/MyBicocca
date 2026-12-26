<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		description?: string;
		/** `ChoiceCard`s of one radio group. */
		children: Snippet;
		/** How many cards share a row. */
		columns?: 2 | 3;
	}

	let { title, description, children, columns = 3 }: Props = $props();

	const id = $props.id();
</script>

<fieldset class="group" aria-describedby={description ? `${id}-description` : undefined}>
	<legend class="legend">
		<h2 class="title">{title}</h2>
	</legend>
	{#if description}<p class="description" id="{id}-description">{description}</p>{/if}
	<div class={['cards', { three: columns === 3 }]} style:--columns={columns}>
		{@render children()}
	</div>
</fieldset>

<style>
	.group {
		/* WebKit can size a grid fieldset from the previews' initial aspect ratio,
		   leaving the following settings on top of the radio cards. */
		display: block;
		min-inline-size: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}

	.legend {
		padding: 0;
	}

	.title {
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
	}

	.description {
		margin-block-start: 4px;
		max-inline-size: 60ch;
		color: var(--text-muted);
		font: var(--type-meta);
		letter-spacing: var(--track-meta);
	}

	.cards {
		display: grid;
		grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
		gap: 8px;
		margin-block-start: 12px;
		margin-inline: -6px;
	}

	/*
	 * Two to a row where three would cut their names (a phone 280 px wide), and under each other where
	 * two would: "Disattivato" takes 117 px with its knob (a phone's page zoomed to 300%).
	 */
	@container page (width < 260px) {
		.cards {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@container page (width < 236px) {
		.cards {
			grid-template-columns: minmax(0, 150px);
		}
	}

	/*
	 * Safari 15 and Chrome 91 know no container queries: the same by the window, 32 px wider than the page,
	 * where the columns kept their widest name's width and the page grew with them. And a card less than
	 * 160 px wide inside has its name alone.
	 */
	@supports not (container-type: inline-size) {
		@media (width < 552px) {
			.three :global(.card .description) {
				display: none;
			}
		}

		@media (width < 372px) {
			.cards :global(.card .description) {
				display: none;
			}
		}

		@media (width < 292px) {
			.cards {
				grid-template-columns: repeat(2, minmax(0, 1fr));
			}
		}

		@media (width < 268px) {
			.cards {
				grid-template-columns: minmax(0, 150px);
			}
		}
	}

	@container page (width >= 600px) {
		.cards {
			gap: 16px;
		}
	}
</style>
