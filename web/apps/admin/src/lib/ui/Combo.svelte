<script lang="ts" module>
	export { preview };

	export interface Choice {
		value: string;
		/** What to know about it, at the end of its line. */
		note?: string;
	}

	const sample = $state({ value: '' });
</script>

<script lang="ts">
	import IconOpen from '~icons/material-symbols/keyboard-arrow-down';
	import Self from './Combo.svelte';
	import Input from './Input.svelte';

	interface Props {
		label: string;
		value: string;
		choices: readonly Choice[];
		/** Said at the end of the list, like why it isn't all there. */
		note?: string;
		placeholder?: string;
		maxlength?: number;
		error?: string;
	}

	/** A text that can be chosen from a list, or typed, which narrows the list. */
	let { label, value = $bindable(), choices, note, ...rest }: Props = $props();

	const id = $props.id();
	let open = $state(false);
	/** Only what is typed narrows the list: opening it again shows everything. */
	let narrowed = $state(false);
	let active = $state(-1);
	let list = $state<HTMLElement>();

	const shown = $derived.by(() => {
		const typed = value.trim().toLowerCase();
		return narrowed ? choices.filter((c) => c.value.toLowerCase().includes(typed)) : choices;
	});
	const showing = $derived(open && (shown.length > 0 || !!note));

	$effect(() => {
		list?.togglePopover(showing);
	});
	$effect(() => {
		if (showing) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
	});

	function show() {
		if (open) return;
		[open, narrowed] = [true, false];
		active = choices.findIndex((c) => c.value === value.trim());
	}

	function hide() {
		[open, active] = [false, -1];
	}

	function choose(choice: Choice) {
		value = choice.value;
		hide();
	}

	function key(event: KeyboardEvent) {
		const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
		if (step) {
			event.preventDefault();
			if (!showing) show();
			else if (shown.length > 0)
				active =
					active < 0 && step < 0 ? shown.length - 1 : (active + step + shown.length) % shown.length;
		} else if (event.key === 'Enter' && showing && shown[active]) {
			event.preventDefault();
			choose(shown[active]);
		} else if (event.key === 'Escape' && showing) {
			event.preventDefault();
			hide();
		}
	}
</script>

<div class="combo" style="--anchor: --{id}">
	<Input
		{label}
		{id}
		{...rest}
		role="combobox"
		aria-autocomplete="list"
		aria-expanded={showing}
		aria-controls="{id}-list"
		aria-activedescendant={showing && active >= 0 ? `${id}-${active}` : undefined}
		bind:value
		onclick={show}
		onblur={hide}
		onkeydown={key}
		oninput={() => {
			[open, narrowed, active] = [true, true, -1];
		}}
	>
		{#snippet end()}
			<!-- The field keeps the focus, and the arrow keys open the list as well. -->
			<button
				type="button"
				tabindex="-1"
				aria-label="Show the list"
				class={{ open: showing }}
				onpointerdown={(event) => event.preventDefault()}
				onclick={() => {
					if (showing) return hide();
					open = false;
					show();
					document.getElementById(id)?.focus();
				}}
			>
				<IconOpen aria-hidden="true" />
			</button>
		{/snippet}
	</Input>
	<div
		id="{id}-list"
		class="list pops"
		popover="manual"
		role="listbox"
		aria-label={label}
		tabindex="-1"
		bind:this={list}
		onpointerdown={(event) => event.preventDefault()}
	>
		{#each shown as choice, i (choice.value)}
			<!-- The keys are those of the field, which has the focus. -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<div
				id="{id}-{i}"
				role="option"
				tabindex="-1"
				aria-selected={choice.value === value.trim()}
				class={['option', { active: i === active }]}
				onpointermove={() => (active = i)}
				onclick={() => choose(choice)}
			>
				<span>{choice.value}</span>
				{#if choice.note}<small>{choice.note}</small>{/if}
			</div>
		{/each}
		{#if note}<p role="status">{note}</p>{/if}
	</div>
</div>

{#snippet preview()}
	{@const some = [
		{ value: '1.2.0-nightly.7', note: '41 installs this week' },
		{ value: '1.1.0', note: '812 installs this week' },
		{ value: '1.0.2' }
	]}
	<div style="display: grid; gap: 190px; inline-size: 360px; min-block-size: 480px">
		<Self
			label="Version"
			choices={some}
			placeholder="Choose one, or type it"
			bind:value={sample.value}
		/>
		<Self label="With nothing to choose" choices={[]} note="They can't be loaded now." value="" />
	</div>
{/snippet}

<style>
	.combo {
		min-inline-size: 0;
	}

	.combo :global(.box) {
		anchor-name: var(--anchor);
	}

	button {
		display: grid;
		place-items: center;
		inline-size: 40px;
		padding: 0;
		border: 0;
		border-radius: var(--r-xs);
		background: none;
		color: var(--text-muted);
	}

	button :global(svg) {
		inline-size: 22px;
		block-size: 22px;
		transition: rotate 160ms var(--ease-out);
	}

	button.open :global(svg) {
		rotate: 180deg;
	}

	.list {
		position: fixed;
		position-anchor: var(--anchor);
		position-area: block-end;
		position-try-fallbacks: flip-block;
		inset: auto;
		inline-size: anchor-size(inline);
		max-block-size: min(304px, 50dvh);
		margin: 6px 0;
		padding: 6px;
		border: 0;
		border-radius: var(--r-md);
		background: var(--surface-raised);
		box-shadow: var(--elev-overlay);
		color: var(--text);
		font: var(--type-ui);
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.option {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 4px 16px;
		min-block-size: 38px;
		padding: 6px 10px;
		border-radius: var(--r-xs);
		font-variant-numeric: tabular-nums;
		cursor: default;
	}

	.option span {
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	small {
		color: var(--text-muted);
		font: var(--type-meta);
		text-align: end;
	}

	.active {
		background: var(--surface-hover);
	}

	[aria-selected='true'] {
		background: var(--container);
		color: var(--on-container);
	}

	[aria-selected='true'] small {
		color: inherit;
	}

	[aria-selected='true'].active {
		background: var(--container-hover);
	}

	p {
		padding: 8px 10px;
		color: var(--text-muted);
		font: var(--type-ui);
	}

	@media (hover: hover) {
		button:hover {
			color: var(--text);
		}
	}

	@media (pointer: coarse) {
		button,
		.option {
			min-block-size: 44px;
		}
	}
</style>
