<script lang="ts">
	import type { Snippet } from 'svelte';
	import IconCloudSlash from '~icons/ph/cloud-slash';
	import IconListNumbers from '~icons/ph/list-numbers';
	import IconWarning from '~icons/ph/warning-circle-fill';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import type { SaveState } from '../attempt.svelte.ts';
	import { pinIfRoom } from '#lib/ui/pinIfRoom.ts';
	import { roomAtEnd } from '#lib/ui/roomAtEnd.ts';

	interface Props {
		/** Where the student is: "6 / 10", or "6" when the page count isn't known. */
		position: string;
		/** On the last page the way on is "Termina il tentativo…", which needs more room. */
		last?: boolean;
		onnavigator: () => void;
		saveState: SaveState;
		retrying: boolean;
		onretry: () => void;
		/** Previous, Next or Finish. */
		children: Snippet;
	}

	let {
		position,
		last = false,
		onnavigator,
		saveState,
		retrying,
		onretry,
		children
	}: Props = $props();
</script>

<!-- Phones and tablets: the page moves stay under the thumb, and on phones, where the bar only
     has room for an icon, a failed save says so here, with its Retry. -->
<div class="dock" {@attach pinIfRoom()} {@attach roomAtEnd()}>
	{#if saveState === 'error' || saveState === 'offline'}
		<div class={['strip', saveState]} role="alert">
			{#if saveState === 'error'}
				<IconWarning aria-hidden="true" />
				<span class="text">{m.quiz_save_failed_long()}</span>
				<Button size="sm" variant="ghost" loading={retrying} onclick={onretry}>
					{m.common_retry()}
				</Button>
			{:else}
				<IconCloudSlash aria-hidden="true" />
				<span class="text">{m.quiz_save_offline_long()}</span>
			{/if}
		</div>
	{/if}
	<nav class={['moves', { last }]} aria-label={m.quiz_pages_label()}>
		<Button
			variant="tonal"
			icon={IconListNumbers}
			label={m.quiz_navigator_open({ position })}
			onclick={onnavigator}
		>
			{position}
		</Button>
		{@render children()}
	</nav>
</div>

<style>
	.dock {
		position: sticky;
		inset-block-end: 0;
		z-index: var(--z-sticky);
		display: grid;
		gap: 8px;
		/* The shell keeps the page clear of a turned phone's housing: the bar goes on to the edges. */
		margin-inline: calc(-1 * var(--safe-left)) calc(-1 * var(--safe-right));
		padding: 10px calc(var(--gutter) + var(--safe-right)) calc(10px + var(--safe-bottom))
			calc(var(--gutter) + var(--safe-left));
		border-block-start: 1px solid var(--hairline);
		background: var(--veil);
		backdrop-filter: var(--veil-filter);
	}

	/* Too little of the question would be left in sight (pinIfRoom): it stands after it. */
	.dock:global([data-unpinned]) {
		position: relative;
		inset: auto;
	}

	.moves {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	/*
	 * "Termina il tentativo…" needs 400 px beside the others: on a 320 px phone it made the page 80 px
	 * wider than the screen. Here the row does without icons, and its words may take a second line inside
	 * the button. The row must not grow: Safari centres the answer being written, and a higher row would
	 * cover its end (QuestionCard.svelte). In enlarged text and a zoomed page the button wraps by itself.
	 */
	@media (320px <= width < 400px) {
		:global(html:not([data-large-text])) .last :global(.btn) {
			flex-shrink: 0;
		}

		:global(html:not([data-large-text])) .last :global(.btn:not(.icon-only) > svg) {
			display: none;
		}

		:global(html:not([data-large-text])) .last :global(.btn:last-child) {
			flex-shrink: 1;
			white-space: normal;
			text-align: center;
		}
	}

	.strip {
		display: flex;
		align-items: center;
		gap: 8px;
		min-block-size: 40px;
		padding: 4px 4px 4px 12px;
		border-radius: var(--r-md);
		font: var(--type-meta);
		font-weight: 550;
	}

	.strip :global(svg) {
		inline-size: 18px;
		block-size: 18px;
		flex-shrink: 0;
	}

	.text {
		flex: 1;
		min-inline-size: 0;
	}

	.error {
		background: var(--danger-container);
		color: var(--on-danger-container);
	}

	.offline {
		background: var(--warning-container);
		color: var(--on-warning-container);
	}

	@media (width >= 600px) {
		.strip {
			display: none;
		}
	}

	@media (width >= 1024px) {
		.dock {
			display: none;
		}
	}
</style>
