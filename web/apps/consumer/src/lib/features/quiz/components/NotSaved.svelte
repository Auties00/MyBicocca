<script lang="ts">
	import IconCloudSlash from '~icons/ph/cloud-slash';
	import IconWarning from '~icons/ph/warning-circle-fill';
	import { m } from '#lib/paraglide/messages.js';

	interface Props {
		/** What keeps the answers from being saved, if anything does. */
		state: 'error' | 'offline' | undefined;
	}

	let { state }: Props = $props();

	const text = $derived(state === 'offline' ? m.shell_offline() : m.quiz_save_failed_short());
</script>

<!-- In the label row of an answer's field. The notice in the row at the page's foot (AttemptDock) is
     what is read out as saving fails; this one is only met on the way to the field. -->
{#if state}
	<span class={['not-saved', state]} role="img" aria-label={text}>
		{#if state === 'offline'}<IconCloudSlash />{:else}<IconWarning />{/if}
		<span class="words">{text}</span>
	</span>
{/if}

<style>
	/* The row must not grow as the mark comes, or the line being written would move. */
	.not-saved {
		display: none;
		align-items: center;
		gap: 4px;
		margin-block: -4px;
		font-weight: 550;
	}

	.not-saved :global(svg) {
		flex-shrink: 0;
		inline-size: 1.25em;
		block-size: 1.25em;
	}

	/* On the label's own line: the icon would set the mark a few pixels higher. */
	.words {
		align-self: baseline;
	}

	.error {
		color: var(--danger);
	}

	.offline {
		color: var(--on-warning-container);
	}

	/*
	 * While the field is in use, where a keyboard opens over the page: Safari pushes the top bar out of
	 * sight then, and may leave the row at the foot behind its keys. This row comes with the field.
	 */
	@media (width < 600px) {
		:global([data-field-box]:focus-within) .not-saved {
			display: inline-flex;
		}
	}

	:global(:where(html[data-pointer='coarse']) [data-field-box]:focus-within) .not-saved {
		display: inline-flex;
	}

	/*
	 * Beside "La tua risposta" in enlarged text there is room for the icon alone, on the words' line. In a
	 * window of 320 px with a scrollbar of 15 the two fit side by side only 8 px closer together.
	 */
	@media (width < 600px) {
		:global(html[data-large-text]) .not-saved {
			margin-inline-start: -8px;
		}

		:global(html[data-large-text]) .words {
			inline-size: 0;
			margin-inline-start: -4px;
			overflow: hidden;
			visibility: hidden;
			white-space: nowrap;
		}
	}
</style>
