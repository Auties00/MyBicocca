<script lang="ts" module>
	export { preview };

	const sample = $state({ open: false, link: '' });
</script>

<script lang="ts">
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Input from '#lib/ui/Input.svelte';
	import { linkFrom } from './link.ts';
	import Self from './LinkDialog.svelte';

	interface Props {
		open: boolean;
		/** Where it leads so far; empty for a new link. */
		href: string;
		onlink: (href: string) => void;
		onremove: () => void;
	}

	let { open = $bindable(), href, onlink, onremove }: Props = $props();

	let typed = $state('');
	let tried = $state(false);
	const link = $derived(linkFrom(typed));

	$effect.pre(() => {
		if (open) [typed, tried] = [href.replace(/^mailto:/, ''), false];
	});

	function submit(event: SubmitEvent) {
		event.preventDefault();
		event.stopPropagation();
		tried = true;
		if (!link) return;
		open = false;
		onlink(link);
	}
</script>

<Dialog bind:open title={href ? 'Change the link' : 'Add a link'}>
	<form onsubmit={submit} novalidate>
		<Input
			label="Address"
			bind:value={typed}
			inputmode="url"
			placeholder="example.org"
			autofocus
			error={tried && !link ? 'That isn’t the address of a page or an email address' : undefined}
		/>
		<div class="actions">
			{#if href}
				<Button
					onclick={() => {
						open = false;
						onremove();
					}}
				>
					Remove the link
				</Button>
			{/if}
			<span></span>
			<Button variant="quiet" onclick={() => (open = false)}>Cancel</Button>
			<Button type="submit" variant="primary">{href ? 'Change it' : 'Add it'}</Button>
		</div>
	</form>
</Dialog>

{#snippet preview()}
	<div style="display: flex; gap: 8px">
		{#each ['', 'https://example.org/'] as to (to)}
			<Button onclick={() => Object.assign(sample, { open: true, link: to })}>
				{to ? 'Change' : 'Add'}
			</Button>
		{/each}
	</div>
	<Self
		bind:open={sample.open}
		href={sample.link}
		onlink={() => undefined}
		onremove={() => undefined}
	/>
{/snippet}

<style>
	form {
		display: grid;
		gap: 16px;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.actions span {
		flex: 1;
	}
</style>
