<script lang="ts" module>
	export { preview };

	const sample = $state<{ open: '' | 'works' | 'fails' }>({ open: '' });
</script>

<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import Button from './Button.svelte';
	import Self from './Confirm.svelte';
	import Dialog from './Dialog.svelte';

	interface Props {
		open: boolean;
		title: string;
		/** What the button that goes ahead says, as a verb: "Delete for good". */
		action: string;
		cancel?: string;
		danger?: boolean;
		/** The dialog stays, with its buttons off, until this is done, and says so if it fails. */
		onconfirm: () => void | Promise<void>;
		/** What happens then. */
		children?: Snippet;
	}

	let {
		open = $bindable(),
		title,
		action,
		cancel = 'Cancel',
		danger = false,
		onconfirm,
		children
	}: Props = $props();

	let actions = $state<HTMLElement>();
	let busy = $state(false);
	let problem = $state<string>();

	$effect(() => {
		if (open) problem = undefined;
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
		if (!problem) return;
		// The buttons lost it while they were off.
		await tick();
		actions?.querySelector('button')?.focus();
	}
</script>

<Dialog bind:open {title} mayClose={() => !busy}>
	{@render children?.()}
	{#if problem}<p class="problem" role="alert">That didn't work: {problem}.</p>{/if}
	<div class="actions" bind:this={actions}>
		<Button variant="quiet" disabled={busy} autofocus onclick={() => (open = false)}>
			{cancel}
		</Button>
		<Button variant={danger ? 'danger' : 'primary'} disabled={busy} onclick={go}>{action}</Button>
	</div>
</Dialog>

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
</style>
