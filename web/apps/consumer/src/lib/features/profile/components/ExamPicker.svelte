<script lang="ts">
	import IconCaretUpDown from '~icons/ph/caret-up-down';
	import IconX from '~icons/ph/x';
	import { italianTitleCase } from '#lib/format/names.ts';
	import { formatCredits } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { compact } from '#lib/ui/media.ts';
	import Overlay from '#lib/ui/Overlay.svelte';
	import Pieces from '#lib/ui/Pieces.svelte';
	import Popover, { type PopoverTriggerProps } from '#lib/ui/Popover.svelte';
	import type { LibrettoRow, YearGroup } from '../transcript.ts';
	import ExamChoices from './ExamChoices.svelte';

	interface Props {
		/** What is left to take, by year; none while the libretto loads. */
		years: readonly YearGroup[];
		picked?: LibrettoRow;
		onpick: (row: LibrettoRow | undefined) => void;
	}

	let { years, picked, onpick }: Props = $props();

	const id = $props.id();
	let open = $state(false);

	function pick(row: LibrettoRow) {
		open = false;
		onpick(row.id === picked?.id ? undefined : row);
	}
</script>

{#snippet choices()}
	<ExamChoices {years} pickedId={picked?.id} onpick={pick} />
{/snippet}

{#snippet opener(props: PopoverTriggerProps | object)}
	<button
		{...props}
		type="button"
		class="opener"
		disabled={years.length === 0}
		aria-labelledby="{id}-label {id}-value"
	>
		<span class="label" id="{id}-label">{m.profile_pick_label()}</span>
		<span class={['value', { empty: !picked }]} id="{id}-value">
			{#if picked}
				<Pieces parts={[italianTitleCase(picked.name), formatCredits(picked.credits)]} />
			{:else}
				{m.profile_pick_choose()}
			{/if}
		</span>
		<IconCaretUpDown class="caret" aria-hidden="true" />
	</button>
{/snippet}

<!-- The next exam, picked from what is left to take: a sheet on a phone, a menu on a wider screen. -->
<div class="picker">
	{#if compact.current}
		{@render opener({
			onclick: () => (open = true),
			'aria-haspopup': 'dialog',
			'aria-expanded': open
		})}
	{:else}
		<div class="menu">
			<Popover bind:open label={m.profile_pick_title()} width="min(24rem, 100vw - 48px)">
				{#snippet trigger(props)}{@render opener(props)}{/snippet}
				<div class="surface">{@render choices()}</div>
			</Popover>
		</div>
	{/if}
	{#if picked}
		<IconButton
			icon={IconX}
			label={m.profile_pick_clear()}
			size="sm"
			onclick={() => onpick(undefined)}
		/>
	{/if}
</div>

{#if compact.current}
	<Overlay bind:open title={m.profile_pick_title()} onlyWhileShown>{@render choices()}</Overlay>
{/if}

<style>
	.picker {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 4px;
	}

	.menu {
		display: grid;
		min-inline-size: 0;
	}

	.opener {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 4px 12px;
		inline-size: 100%;
		min-block-size: var(--control-h);
		padding: 8px 12px;
		border: 1px solid var(--hairline-strong);
		border-radius: var(--r-sm);
		background: transparent;
		color: var(--text);
		font: var(--type-ui);
		text-align: start;
		cursor: pointer;
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	.opener:disabled {
		color: var(--text-muted);
		cursor: default;
	}

	@media (hover: hover) {
		.opener:enabled:hover {
			background: var(--state-hover);
		}
	}

	.opener:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	.label {
		color: var(--text-muted);
	}

	.value {
		min-inline-size: 0;
		font: var(--type-ui-strong);
		overflow-wrap: anywhere;
	}

	.value.empty {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.opener :global(.caret) {
		inline-size: 16px;
		block-size: 16px;
		color: var(--icon-subtle);
	}

	.surface {
		/* On the menu's own surface the rows need a ground of their own. */
		--row-fill: var(--row-tint);
		padding: 12px;
	}

	:global(html[data-large-text]) .opener {
		grid-template-columns: minmax(0, 1fr) auto;
	}

	:global(html[data-large-text]) .opener .label {
		grid-column: 1 / -1;
	}
</style>
