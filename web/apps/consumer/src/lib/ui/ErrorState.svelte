<script module lang="ts">
	/**
	 * How long a storage without an answer (data/idb.ts) is left before the page asks to close tabs and the
	 * browser: above data that is there nothing is said, in place of it that it is still being read. The
	 * page reads again by itself once it answers (data/storageReload.ts), and a busy device only takes
	 * long: an iPad's simulator at the end of its strength answered 11.5 s after the read was given up on,
	 * the calendar whole meanwhile, and 3 s after it, the library's account (iOS 18.6, CI runs 52878852159
	 * and 53017330283, 31 December 2026).
	 */
	export const MAY_ANSWER_MS = 15_000;
	/** Given once more where the device slept over the wait: the answer may be here, behind the timer. */
	const AFTER_SLEEP_MS = 500;
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconCloudSlash from '~icons/ph/cloud-slash';
	import IconCloudWarning from '~icons/ph/cloud-warning-duotone';
	import IconWarning from '~icons/ph/warning';
	import { network } from '#lib/data/network.svelte.ts';
	import { formatRelative } from '#lib/format/dates.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from './Button.svelte';
	import Spinner from './Spinner.svelte';
	import { pressOver } from './steady.svelte.ts';

	interface Props {
		/** What failed, in a full sentence ("Non è stato possibile caricare gli esami."). */
		message: string;
		/** Page variant only: a short heading above the message. */
		title?: string;
		/** Shows a Retry button. */
		onretry?: () => void;
		retrying?: boolean;
		/** Another way on, after Retry. Left out where there is none: two share a row of their own. */
		action?: Snippet;
		/**
		 * page: nothing to show, the error replaces the content.
		 * stale: data from a previous load stays visible; this is a slim notice above it. Offline,
		 * where the shell's band already says so and a retry can't work, it only dates the data.
		 * Either says that the storage gives no answer only once it lasts (`MAY_ANSWER_MS`).
		 */
		variant?: 'page' | 'stale';
		/**
		 * Nothing asks for what failed again by itself, as a query does, or there is a way on to offer:
		 * whatever it is, it is said at once.
		 */
		asked?: boolean;
		/** When the visible (stale) data was last loaded: "updated 3 h ago". */
		updatedAt?: Date;
		/** page: the error is the whole page, centred in it, as `EmptyState size="page"`. */
		size?: 'page' | 'section';
	}

	let {
		message,
		title,
		onretry,
		retrying = false,
		action,
		variant = 'page',
		asked = false,
		updatedAt,
		size = 'section'
	}: Props = $props();

	const updated = $derived(
		updatedAt ? m.ui_updated_ago({ time: formatRelative(updatedAt) }) : undefined
	);
	const two = $derived(!!onretry && !!action);

	/* Only what is said waits, here: the error itself is known at once to whoever decides by it. */
	const mayAnswer = $derived(!asked && message.includes(m.common_error_storage_not_answering()));
	let waited = $state(false);
	$effect(() => {
		if (!mayAnswer) return;
		let gone = false;
		let timer: ReturnType<typeof setTimeout>;
		const wait = (ms: number) => {
			const due = Date.now() + ms;
			timer = setTimeout(async () => {
				if (Date.now() - due > AFTER_SLEEP_MS) return wait(AFTER_SLEEP_MS);
				await pressOver();
				if (!gone) waited = true;
			}, ms);
		};
		wait(MAY_ANSWER_MS);
		return () => {
			gone = true;
			waited = false;
			clearTimeout(timer);
		};
	});
</script>

{#snippet staleRetry()}
	<Button variant="ghost" size="sm" icon={IconArrowClockwise} loading={retrying} onclick={onretry}>
		{m.common_retry()}
	</Button>
{/snippet}

{#if variant === 'stale'}
	{#if !network.online}
		{#if updatedAt}
			<p class="offline">
				<IconCloudSlash aria-hidden="true" />
				{m.ui_offline_data_from({ time: formatRelative(updatedAt) })}
			</p>
		{/if}
	{:else if !mayAnswer || waited}
		<div class={['stale', { two }]} role="status">
			<IconWarning class="stale-glyph" aria-hidden="true" />
			<p class="stale-text">
				{message}
				{#if updated}<span class="updated">{updated}</span>{/if}
			</p>
			{#if two}
				<div class="ways">
					{@render staleRetry()}
					{@render action?.()}
				</div>
			{:else}
				{#if onretry}{@render staleRetry()}{/if}
				{@render action?.()}
			{/if}
		</div>
	{/if}
{:else if mayAnswer && !waited}
	<div class={['reading', { whole: size === 'page' }]} role="status" data-still-reading>
		<Spinner size={24} />
		<p class="message">{m.common_error_storage_slow()}</p>
	</div>
{:else}
	<div class={['error', { whole: size === 'page' }]} role="alert">
		<span class="glyph"><IconCloudWarning aria-hidden="true" /></span>
		<p class="title">{title ?? m.ui_error_title()}</p>
		<p class="message">{message}</p>
		{#if updated}<p class="updated">{updated}</p>{/if}
		{#if onretry || action}
			<div class="action">
				{#if onretry}
					<Button variant="tonal" icon={IconArrowClockwise} loading={retrying} onclick={onretry}>
						{m.common_retry()}
					</Button>
				{/if}
				{@render action?.()}
			</div>
		{/if}
	</div>
{/if}

<style>
	.error,
	.reading {
		display: grid;
		justify-items: center;
		gap: 6px;
		padding: var(--sp-8) var(--sp-4);
		text-align: center;
	}

	.reading {
		gap: var(--sp-3);
		color: var(--text-muted);
	}

	.glyph {
		display: grid;
		margin-block-end: 10px;
		color: var(--danger);
	}

	.glyph :global(svg) {
		inline-size: 40px;
		block-size: 40px;
	}

	.title {
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
	}

	.message {
		max-inline-size: 46ch;
		color: var(--text-muted);
		font-size: 0.9375rem;
	}

	.updated {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.action {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: var(--sp-2);
		margin-block-start: 14px;
	}

	/* One row, the text wrapping beside the retry, which goes under it where large text needs the width. */
	.stale {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--sp-3);
		min-block-size: 44px;
		padding: 6px 6px 6px 14px;
		border-radius: var(--r-md);
		background: var(--warning-container);
		color: var(--on-warning-container);
		box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--warning) 14%, transparent);
	}

	.stale :global(.stale-glyph) {
		flex: none;
		inline-size: var(--icon);
		block-size: var(--icon);
		color: var(--warning);
	}

	/* Room for the longest word the messages use ("connessione", "unavailable"). */
	.stale-text {
		flex: 1 1 7.5em;
		min-inline-size: 0;
		padding-block: 4px;
		font: var(--type-ui);
		font-weight: 400;
	}

	.stale > :global(button) {
		margin-inline-start: auto;
	}

	/* Two ways on stand under the text, and start at its edge. */
	.two {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		grid-column: 2;
		gap: 0 var(--sp-2);
		/* The padding of a button without a fill. */
		margin-inline-start: -12px;
	}

	.stale-text .updated {
		display: block;
		color: inherit;
		opacity: 0.8;
	}

	.offline {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.offline :global(svg) {
		flex: none;
		inline-size: 16px;
		block-size: 16px;
	}

	.whole {
		min-block-size: min(60dvh, 480px);
		align-content: center;
		padding-block: var(--sp-9);
	}
</style>
