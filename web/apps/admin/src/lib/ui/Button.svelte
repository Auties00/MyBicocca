<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import type { HTMLButtonAttributes, SvelteHTMLElements } from 'svelte/elements';
	import IconPlus from '~icons/material-symbols/add';
	import Self from './Button.svelte';
	import Loading from './Loading.svelte';
	import { keysOf, tooltip, type Tip } from './tooltip.svelte.ts';

	interface Props extends Omit<HTMLButtonAttributes, 'class'> {
		/** primary = the one main action of a view; quiet = in toolbars and rows. */
		variant?: 'primary' | 'normal' | 'quiet' | 'danger';
		icon?: Component<SvelteHTMLElements['svg']>;
		/** Needed when there is no text; also shown as a tooltip. */
		label?: string;
		/** The shortcut that does the same, shown in the tooltip: "Ctrl+Z". */
		keys?: string;
		tipSide?: Tip['side'];
		/** A toggle that is on. */
		pressed?: boolean;
		/** For the one thing a page is there for. */
		large?: boolean;
		/** What it does is under way; its icon makes room for that. */
		busy?: boolean;
		/** Makes it a link; with `download` it saves that file under this name. */
		href?: string;
		download?: string;
		target?: '_blank';
		rel?: string;
		children?: Snippet;
	}

	let {
		variant = 'normal',
		icon: Icon,
		label,
		keys,
		tipSide,
		pressed,
		large = false,
		busy = false,
		href,
		children,
		type = 'button',
		...rest
	}: Props = $props();

	/** The names that `aria-keyshortcuts` knows. */
	const NAMES: Record<string, string> = { Ctrl: 'Control', Esc: 'Escape', Del: 'Delete', '−': '-' };
	const spoken = $derived(
		keys &&
			keysOf(keys)
				.map((k) => (k === '+' ? 'Plus' : (NAMES[k] ?? k)))
				.join('+')
	);
</script>

<svelte:element
	this={href === undefined ? 'button' : 'a'}
	type={href === undefined ? type : undefined}
	{href}
	{...rest}
	class={['button', variant, { bare: !children, large }]}
	aria-busy={busy || undefined}
	aria-label={children ? rest['aria-label'] : label}
	aria-keyshortcuts={spoken}
	aria-pressed={pressed}
	{@attach tooltip(() => (label ? { text: label, keys, side: tipSide } : undefined))}
>
	{#if busy}<Loading size={large ? 24 : 20} />{:else if Icon}<Icon aria-hidden="true" />{/if}
	{#if children}<span>{@render children()}</span>{/if}
</svelte:element>

{#snippet preview()}
	<div style="display: flex; flex-wrap: wrap; gap: 8px">
		{#each ['primary', 'normal', 'quiet', 'danger'] as const as kind (kind)}
			<Self variant={kind} icon={IconPlus}>Add</Self>
			<Self variant={kind} disabled>Not now</Self>
		{/each}
		<Self variant="quiet" icon={IconPlus} label="Add" keys="A" />
		<Self variant="quiet" icon={IconPlus} label="Can't be added now" disabled />
		<Self variant="quiet" pressed>On</Self>
		<Self href="#Button" download="demo.txt">A link</Self>
		<Self variant="primary" busy>Looking…</Self>
		<Self icon={IconPlus} label="Checking" busy />
		<Self variant="primary" icon={IconPlus} large>The main thing</Self>
	</div>
{/snippet}

<style>
	.button {
		--bg: var(--surface-hover);
		--bg-hover: color-mix(in oklab, var(--surface-hover), var(--text) 9%);
		--bg-press: color-mix(in oklab, var(--surface-hover), var(--text) 16%);
		--fg: var(--text);
		/* Half its height: a larger radius would only start to show at the end of an animation. */
		--round: 18px;
		--loading: currentcolor;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-block-size: 36px;
		padding-inline: 16px;
		/* `--corners` comes from a bar whose buttons all keep the same ones. */
		border-radius: var(--corners, var(--round));
		background: var(--bg);
		color: var(--fg);
		font: var(--type-ui-strong);
		white-space: nowrap;
		text-decoration: none;
		transition:
			border-radius var(--spatial-fast),
			background-color var(--effects-fast);
	}

	.button :global(svg) {
		inline-size: 20px;
		block-size: 20px;
	}

	.bare {
		inline-size: 36px;
		padding: 0;
	}

	.large {
		--round: 24px;
		min-block-size: 48px;
		padding-inline: 24px;
		font-size: 1rem;
	}

	.large :global(svg) {
		inline-size: 24px;
		block-size: 24px;
	}

	.primary {
		--bg: var(--accent);
		--bg-hover: var(--accent-hover);
		--bg-press: var(--accent-press);
		--fg: var(--on-accent);
	}

	.quiet {
		--bg: transparent;
		--bg-hover: var(--surface-hover);
	}

	.danger {
		--bg: var(--danger-container);
		--bg-hover: color-mix(in oklab, var(--danger-container), var(--on-danger-container) 10%);
		--bg-press: color-mix(in oklab, var(--danger-container), var(--on-danger-container) 18%);
		--fg: var(--on-danger-container);
	}

	.button[aria-pressed='true'] {
		--bg: var(--container);
		--bg-hover: var(--container-hover);
		--bg-press: var(--container-press);
		--fg: var(--on-container);
		border-radius: var(--corners, 12px);
	}

	@media (hover: hover) {
		.button:hover:not(:disabled) {
			background: var(--bg-hover);
			transition-duration: 0s;
		}
	}

	.button:active:not(:disabled) {
		border-radius: var(--corners, 8px);
		background: var(--bg-press);
	}

	.button:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	/* A dimmed crimson would look like something chosen. */
	.primary:disabled {
		--bg: color-mix(in srgb, var(--text) 16%, transparent);
		--fg: var(--text);
	}

	@media (pointer: coarse) {
		.button:not(.large) {
			--round: 22px;
			min-block-size: 44px;
		}

		.bare {
			inline-size: 44px;
		}
	}
</style>
