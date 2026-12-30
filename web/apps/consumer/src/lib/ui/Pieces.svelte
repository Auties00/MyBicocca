<script lang="ts" module>
	import type { Snippet } from 'svelte';

	export interface Piece {
		/** A snippet for a fact that is more than text: a time that runs, a code. */
		text: string | Snippet;
		tone?: 'warning' | 'danger';
	}
</script>

<script lang="ts">
	interface Props {
		/**
		 * The facts, or a text that may hold them already: "2 PDF · 1 video". A text without a dot is
		 * written as it is.
		 */
		parts: string | readonly (string | Piece)[];
	}

	let { parts }: Props = $props();

	/* Between two facts for whoever hears or copies the line: the dot is only drawn. */
	const SPACE = ' ';

	const pieces = $derived(
		(typeof parts === 'string' ? parts.split(' · ') : parts).map((part): Piece =>
			typeof part === 'string' ? { text: part } : part
		)
	);
</script>

<!-- An address breaks before its @ where it has no room, not before its last letter. -->
{#snippet words(text: string)}{#each text.split(/(?=@)/) as part, index (index)}{#if index}<wbr
			/>{/if}{part}{/each}{/snippet}

<!-- Facts in a line, "2 PDF · 1 video": the line breaks between two of them, never inside one that
     fits a line, and the dot goes where it breaks: each stands before its fact, and those that would
     begin a line lie outside the edge, where nothing is drawn. -->
{#if typeof parts === 'string' && pieces.length === 1}
	{@render words(parts)}
{:else}
	<span class="pieces">
		<span class="run">
			{#each pieces as piece, index (index)}
				<span class={['piece', piece.tone]}>
					{#if typeof piece.text === 'string'}{@render words(
							piece.text
						)}{:else}{@render piece.text()}{/if}{SPACE}
				</span>
			{/each}
		</span>
	</span>
{/if}

<style>
	.pieces {
		/* As wide as " · " in the text: what fitted a line still does. */
		--dot: 0.5em;
		/*
		 * One box in its line: Safari counts each fact as a line of its own where a row has a limit of
		 * lines, and cut the facts after it. The other browsers never counted them.
		 */
		display: inline-block;
		inline-size: 100%;
		min-inline-size: 0;
		vertical-align: top;
		clip-path: inset(-1em -100vw -1em 0);
	}

	/* Firefox prints nothing of a clipped box from the second sheet on; its dots at a line’s start show there. */
	@media print {
		@supports (-moz-appearance: none) {
			.pieces {
				clip-path: none;
			}
		}
	}

	.run {
		display: flex;
		flex-wrap: wrap;
		margin-inline-start: calc(-1 * var(--dot));
	}

	.piece {
		position: relative;
		min-inline-size: 0;
		max-inline-size: 100%;
		padding-inline-start: var(--dot);
	}

	.piece::before {
		content: '·';
		position: absolute;
		inset-inline-start: 0;
		inline-size: var(--dot);
		text-align: center;
	}

	.piece:first-child::before {
		content: none;
	}

	.warning {
		color: var(--warning);
		font-weight: 550;
	}

	.danger {
		color: var(--danger);
		font-weight: 550;
	}
</style>
