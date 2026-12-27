<script lang="ts" module>
	export { preview };

	const sample = $state({ open: false });
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';
	import Self from './Dialog.svelte';

	interface Props {
		open: boolean;
		title?: string;
		/** Instead of the title. The words that name the dialog have to carry this id. */
		header?: Snippet<[id: string]>;
		/** In pixels, if there is room. */
		width?: number;
		/** Asked before Escape or a click outside closes it. */
		mayClose?: () => boolean;
		children?: Snippet;
	}

	let {
		open = $bindable(),
		title,
		header,
		width = 420,
		mayClose = () => true,
		children
	}: Props = $props();

	const id = $props.id();
	let dialog = $state<HTMLDialogElement>();

	$effect(() => {
		if (open && !dialog?.open) dialog?.showModal();
		else if (!open && dialog?.open) dialog.close();
	});

	function leave(): void {
		if (mayClose()) open = false;
	}

	/** By the key, because browsers close on a second Escape whatever `cancel` is told. */
	function keydown(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		event.stopPropagation();
		leave();
	}
</script>

<dialog
	bind:this={dialog}
	style:--width="{width}px"
	aria-labelledby="{id}-title"
	onkeydown={keydown}
	oncancel={(e) => {
		e.preventDefault();
		leave();
	}}
	onclose={() => (open = false)}
	onpointerdown={(e) => {
		if (e.target === dialog) leave();
	}}
>
	<div class="inside">
		{#if header}{@render header(`${id}-title`)}{:else}<h2 id="{id}-title">{title}</h2>{/if}
		{@render children?.()}
	</div>
</dialog>

{#snippet preview()}
	<div><Button onclick={() => (sample.open = true)}>Open</Button></div>
	<Self bind:open={sample.open} title="A dialog">
		<p>Escape or a click outside closes it.</p>
	</Self>
{/snippet}

<style>
	dialog {
		inline-size: min(var(--width), 100vw - 24px);
		max-block-size: calc(100dvh - 24px);
		margin: auto;
		overflow-y: auto;
		border-radius: var(--r-lg);
		background: var(--surface-raised);
		color: var(--text);
		box-shadow: var(--elev-overlay);
	}

	dialog::backdrop {
		background: var(--scrim);
	}

	.inside {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 12px;
		padding: 22px 22px 18px;
		color: var(--text-muted);
		font: var(--type-ui);
	}

	h2 {
		color: var(--text);
		font: var(--type-title-m);
		overflow-wrap: anywhere;
	}

	@media (prefers-reduced-motion: no-preference) {
		dialog[open] {
			animation: rise 180ms var(--ease-out);
		}

		dialog[open]::backdrop {
			animation: appear 180ms;
		}
	}

	@keyframes rise {
		from {
			opacity: 0;
			translate: 0 10px;
		}
	}

	@keyframes appear {
		from {
			opacity: 0;
		}
	}
</style>
