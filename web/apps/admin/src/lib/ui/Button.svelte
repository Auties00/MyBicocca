<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import type { HTMLButtonAttributes, SvelteHTMLElements } from 'svelte/elements';
	import IconPlus from '~icons/ph/plus';
	import Self from './Button.svelte';

	interface Props extends Omit<HTMLButtonAttributes, 'class'> {
		/** primary = the one main action of a view; quiet = in toolbars and rows. */
		variant?: 'primary' | 'normal' | 'quiet' | 'danger';
		icon?: Component<SvelteHTMLElements['svg']>;
		/** Needed when there is no text; also shown as a tooltip. */
		label?: string;
		/** A toggle that is on. */
		pressed?: boolean;
		children?: Snippet;
	}

	let {
		variant = 'normal',
		icon: Icon,
		label,
		pressed,
		children,
		type = 'button',
		...rest
	}: Props = $props();
</script>

<button
	{type}
	{...rest}
	class={[variant, { bare: !children }]}
	aria-label={children ? undefined : label}
	title={label}
	aria-pressed={pressed}
>
	{#if Icon}<Icon aria-hidden="true" />{/if}
	{#if children}<span>{@render children()}</span>{/if}
</button>

{#snippet preview()}
	<div style="display: flex; flex-wrap: wrap; gap: 8px">
		{#each ['primary', 'normal', 'quiet', 'danger'] as const as kind (kind)}
			<Self variant={kind} icon={IconPlus}>Add</Self>
			<Self variant={kind} disabled>Not now</Self>
		{/each}
		<Self variant="quiet" icon={IconPlus} label="Add" />
		<Self variant="quiet" pressed>On</Self>
	</div>
{/snippet}

<style>
	button {
		--bg: var(--container);
		--bg-hover: var(--container-hover);
		--fg: var(--on-container);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-block-size: 32px;
		padding-inline: 12px;
		border-radius: var(--r-xs);
		background: var(--bg);
		color: var(--fg);
		font: var(--type-ui-strong);
		white-space: nowrap;
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	button :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	.bare {
		inline-size: 32px;
		padding: 0;
	}

	.primary {
		--bg: var(--accent);
		--bg-hover: var(--accent-hover);
		--fg: var(--on-accent);
	}

	.quiet {
		--bg: transparent;
		--bg-hover: var(--state-hover);
		--fg: var(--text);
	}

	.danger {
		--bg: var(--danger-container);
		--bg-hover: color-mix(in oklab, var(--danger-container), var(--danger) 12%);
		--fg: var(--on-danger-container);
	}

	button[aria-pressed='true'] {
		--bg: var(--container);
		--bg-hover: var(--container-hover);
		--fg: var(--on-container);
	}

	@media (hover: hover) {
		button:hover:not(:disabled) {
			background: var(--bg-hover);
			transition-duration: 0s;
		}
	}

	button:active:not(:disabled) {
		background: color-mix(in oklab, var(--bg-hover), currentColor 8%);
	}

	button:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	@media (pointer: coarse) {
		button {
			min-block-size: 44px;
		}

		.bare {
			inline-size: 44px;
		}
	}
</style>
