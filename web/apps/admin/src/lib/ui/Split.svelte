<script lang="ts" module>
	export { preview };

	export interface Choice {
		text: string;
		/** What it does, in a few words below. */
		about?: string;
		disabled?: boolean;
		onclick: () => void;
	}
</script>

<script lang="ts">
	import IconOpen from '~icons/material-symbols/keyboard-arrow-down';
	import Button from './Button.svelte';
	import Self from './Split.svelte';

	interface Props extends Omit<Choice, 'about'> {
		/** What else can be done; open to choose even while the first can't be. */
		more: readonly Choice[];
		/** What the small button opens, for those who can't see it. */
		label: string;
	}

	/** The main action, and a small button beside it with others like it. */
	let { text, disabled, onclick, more, label }: Props = $props();

	const id = $props.id();
	let menu = $state<HTMLElement>();
	let open = $state(false);
</script>

<div class={['split', { open }]}>
	<Button variant="primary" {disabled} {onclick}>{text}</Button>
	<Button
		variant="primary"
		icon={IconOpen}
		{label}
		popovertarget={id}
		aria-expanded={open}
		style="anchor-name: --{id}"
	/>
</div>
<div
	{id}
	popover
	class="pops"
	style="position-anchor: --{id}"
	bind:this={menu}
	ontoggle={(e) => (open = e.newState === 'open')}
>
	{#each more as one (one.text)}
		<button
			disabled={one.disabled}
			onclick={() => {
				menu?.hidePopover();
				one.onclick();
			}}
		>
			{one.text}
			{#if one.about}<small>{one.about}</small>{/if}
		</button>
	{/each}
</div>

{#snippet preview()}
	{@const others = [
		{ text: 'Show it again…', about: 'Also to those who closed it', onclick: () => {} }
	]}
	<div style="display: flex; gap: 12px">
		<Self text="Change the text…" label="More" onclick={() => {}} more={others} />
		<Self text="Change the text…" label="More" disabled onclick={() => {}} more={others} />
	</div>
{/snippet}

<style>
	.split {
		display: inline-flex;
		gap: 2px;
	}

	.split > :global(.button:first-child) {
		border-start-end-radius: 4px;
		border-end-end-radius: 4px;
	}

	.split > :global(.button:last-child) {
		border-start-start-radius: 4px;
		border-end-start-radius: 4px;
	}

	.split.open > :global(.button:last-child) {
		border-radius: 18px;
	}

	.split > :global(.button:last-child > svg) {
		transition: rotate var(--spatial-fast);
	}

	.split.open > :global(.button:last-child > svg) {
		rotate: 180deg;
	}

	[popover] {
		--from: 6px;
		position: fixed;
		position-area: block-start span-inline-start;
		position-try-fallbacks: flip-block, flip-inline;
		inset: auto;
		min-inline-size: 220px;
		margin: 0 0 8px;
		padding: 6px;
		border-radius: var(--r-md);
		background: var(--surface-raised);
		box-shadow: var(--elev-overlay);
		color: var(--text);
		font: var(--type-ui-strong);
	}

	button {
		display: grid;
		inline-size: 100%;
		padding: 9px 14px;
		border-radius: 12px;
		text-align: start;
		transition: background-color var(--effects-fast);
	}

	button:hover:not(:disabled) {
		background: var(--surface-hover);
	}

	button:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	small {
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
