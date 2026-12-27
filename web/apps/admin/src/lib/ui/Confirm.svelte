<script lang="ts" module>
	export { preview };

	const sample = $state<{ open: '' | 'works' | 'fails' }>({ open: '' });
</script>

<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import Button from './Button.svelte';
	import Self from './Confirm.svelte';

	interface Props {
		open: boolean;
		title: string;
		/** What the button that goes ahead says, as a verb: "Delete for good". */
		action: string;
		danger?: boolean;
		/** The dialog stays, with its buttons off, until this is done, and says so if it fails. */
		onconfirm: () => void | Promise<void>;
		/** What happens then. */
		children?: Snippet;
	}

	let { open = $bindable(), title, action, danger = false, onconfirm, children }: Props = $props();

	const id = $props.id();
	let dialog = $state<HTMLDialogElement>();
	let busy = $state(false);
	let problem = $state<string>();

	$effect(() => {
		if (open && !dialog?.open) {
			problem = undefined;
			dialog?.showModal();
		} else if (!open && dialog?.open) dialog.close();
	});

	async function go() {
		busy = true;
		problem = undefined;
		try {
			await onconfirm();
			open = false;
		} catch (e) {
			problem = e instanceof Error ? e.message : String(e);
		} finally {
			busy = false;
		}
		// The buttons lost it while they were off.
		await tick();
		dialog?.querySelector<HTMLElement>('.actions button')?.focus();
	}
</script>

<dialog
	bind:this={dialog}
	aria-labelledby="{id}-title"
	oncancel={(e) => busy && e.preventDefault()}
	onclose={() => (open = false)}
	onpointerdown={(e) => {
		if (e.target === dialog && !busy) open = false;
	}}
>
	<div class="inside">
		<h2 id="{id}-title">{title}</h2>
		{@render children?.()}
		{#if problem}<p class="problem" role="alert">That didn't work: {problem}</p>{/if}
		<div class="actions">
			<Button variant="quiet" disabled={busy} autofocus onclick={() => (open = false)}>
				Cancel
			</Button>
			<Button variant={danger ? 'danger' : 'primary'} disabled={busy} onclick={go}>{action}</Button>
		</div>
	</div>
</dialog>

{#snippet preview()}
	<div style="display: flex; gap: 8px">
		<Button variant="danger" onclick={() => (sample.open = 'works')}>Delete…</Button>
		<Button variant="danger" onclick={() => (sample.open = 'fails')}>Delete, but it fails…</Button>
	</div>
	<Self
		bind:open={() => sample.open !== '', (open) => !open && (sample.open = '')}
		title="Delete this recording?"
		action="Delete for good"
		danger
		onconfirm={() =>
			new Promise((done, fail) =>
				setTimeout(sample.open === 'works' ? done : () => fail(new Error('no connection')), 600)
			)}
	>
		<p>The walk from 21 December is deleted for everyone and can't be brought back.</p>
	</Self>
{/snippet}

<style>
	dialog {
		inline-size: min(420px, 100vw - 32px);
		margin: auto;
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
		gap: 12px;
		padding: 22px 22px 18px;
		color: var(--text-muted);
		font: var(--type-ui);
	}

	h2 {
		color: var(--text);
		font: var(--type-title-m);
	}

	.problem {
		color: var(--danger);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 8px;
		margin-block-start: 8px;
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
