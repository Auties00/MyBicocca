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

	/** What stands under the notice: let go of, the row slides that far under the window's edge. */
	let moves = $state(0);
	let row = $state<HTMLElement>();
	/** One of its buttons has the focus, by Tab or a switch: then they come back over the edge. */
	let reached = $state(false);
	/** Not by a press, under which the button would move away. */
	const reach = ({ target }: FocusEvent) =>
		(reached =
			target instanceof Element && !!row?.contains(target) && target.matches(':focus-visible'));
	const notice = $derived(saveState === 'error' || saveState === 'offline');
</script>

<svelte:document onfocusin={reach} />

<!-- Phones and tablets: the page moves stay under the thumb, and as the bar only has room for an
     icon, a failed save says so here, with its Retry. Of a row let go of (pinIfRoom) the notice
     stays in sight: who writes on must know that nothing is being saved. -->
<div
	class={['dock', { notice }]}
	style:--moves="{reached ? 0 : moves}px"
	{@attach pinIfRoom(0, true)}
	{@attach roomAtEnd()}
>
	{#if notice}
		<div class={['strip', saveState]} role="alert" data-foremost>
			{#if saveState === 'error'}
				<IconWarning aria-hidden="true" />
				<span class="text long">{m.quiz_save_failed_long()}</span>
				<span class="text short" aria-hidden="true">{m.quiz_save_failed_short()}</span>
				<Button size="sm" variant="ghost" loading={retrying} onclick={onretry}>
					{m.common_retry()}
				</Button>
			{:else}
				<IconCloudSlash aria-hidden="true" />
				<span class="text long">{m.quiz_save_offline_long()}</span>
				<span class="text short" aria-hidden="true">{m.shell_offline()}</span>
			{/if}
		</div>
	{/if}
	<nav
		class={['moves', { last }]}
		bind:offsetHeight={moves}
		bind:this={row}
		aria-label={m.quiz_pages_label()}
	>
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

	/* Raised over the iPhone's keyboard (overKeys) it leaves no strip of the page to be seen under it. A
	   shadow, for a box down there would lengthen the page. */
	.dock:global([data-over-keys]) {
		box-shadow: 0 40px 0 var(--bg);
	}

	.short {
		display: none;
	}

	/*
	 * With a notice only the buttons go, under the window's edge: 62 px stay instead of 117. In enlarged
	 * text the notice shows one line, or it would cover the answer again; it is still announced in full.
	 * So it does pinned too: a height that changed with the state would have pinIfRoom go back and forth.
	 */
	@media (320px <= width < 1024px) {
		.dock.notice:global([data-unpinned]) {
			position: sticky;
			/* 2 px more than their height, or a line of them showed. */
			inset-block-end: calc(-12px - var(--safe-bottom) - var(--moves));
		}

		:global(html[data-large-text]) .dock.notice .long {
			position: absolute;
			inline-size: 1px;
			block-size: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}

		:global(html[data-large-text]) .dock.notice .short {
			display: block;
		}
	}

	.moves {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	/* In a page zoomed to 200% even wrapped words are too wide for one row. */
	@media (width < 320px) {
		.moves {
			flex-wrap: wrap;
		}

		.moves :global(.btn:last-child:not(:first-child)) {
			margin-inline-start: auto;
		}
	}

	/*
	 * "Termina il tentativo…" needs 400 px beside the others: on a 320 px phone it made the page 80 px
	 * wider than the screen. Here the row does without icons, and its words may take a second line inside
	 * the button. The row must not grow: Safari centres the answer being written, and a higher row would
	 * cover its end (QuestionCard.svelte). In enlarged text the button wraps by itself.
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

	/*
	 * In enlarged text a phone's row holds the words whole without their icons: "Avan-ti" stood on two
	 * lines, and the dock took a third of what the keyboard leaves. Too narrow even so, the way on goes
	 * under the others.
	 */
	@media (width < 600px) {
		:global(html[data-large-text]) .moves {
			flex-wrap: wrap;
			overflow-wrap: normal;
		}

		:global(html[data-large-text]) .moves :global(.text) {
			text-align: center;
		}

		:global(html[data-large-text]) .moves :global(.btn:not(.icon-only) > svg) {
			display: none;
		}

		:global(html[data-large-text]) .moves :global(.btn:last-child:not(:first-child)) {
			flex-grow: 1;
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

	/* On 320 px in enlarged text "Non salvato" has one line only without the icon beside it. */
	@media (320px <= width < 360px) {
		:global(html[data-large-text]) .strip > :global(svg) {
			display: none;
		}
	}

	.error {
		background: var(--danger-container);
		color: var(--on-danger-container);
	}

	.offline {
		background: var(--warning-container);
		color: var(--on-warning-container);
	}

	@media (width >= 1024px) {
		.dock {
			display: none;
		}
	}
</style>
