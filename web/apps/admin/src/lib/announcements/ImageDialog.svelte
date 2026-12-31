<script lang="ts" module>
	export { preview };

	const sample = $state<{ open: boolean; image: Picked | null }>({ open: false, image: null });

	/** A new image from a file, or one that is in the text already. */
	export type Picked = File | { src: string; alt: string };
</script>

<script lang="ts">
	import type { AnnouncementImage } from '@mybicocca/lab-server/protocol';
	import { MAX_IMAGE_TEXT } from '@mybicocca/lab-server/protocol';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Input from '#lib/ui/Input.svelte';
	import calendar from './calendar.webp';
	import Self from './ImageDialog.svelte';
	import { shrink } from './picture.ts';

	interface Props {
		open: boolean;
		image: Picked | null;
		send: (image: Blob) => Promise<AnnouncementImage>;
		/** With where it is kept, if it is new. */
		ondone: (alt: string, kept: AnnouncementImage | null) => void;
		onremove: () => void;
	}

	let { open = $bindable(), image, send, ondone, onremove }: Props = $props();

	let alt = $state('');
	let tried = $state(false);
	let busy = $state(false);
	let problem = $state<string>();
	let shown = $state('');
	const isNew = $derived(image instanceof File);

	$effect.pre(() => {
		if (!open || !image) return;
		[tried, busy, problem] = [false, false, undefined];
		if (!(image instanceof File)) {
			({ src: shown, alt } = image);
			return;
		}
		const address = URL.createObjectURL(image);
		[shown, alt] = [address, ''];
		return () => URL.revokeObjectURL(address);
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		event.stopPropagation();
		tried = true;
		const said = alt.trim();
		if (!said || busy) return;
		let kept: AnnouncementImage | null = null;
		if (image instanceof File) {
			busy = true;
			problem = undefined;
			try {
				let small: Blob;
				try {
					small = await shrink(image);
				} catch {
					throw new Error("this browser can't read that file as an image");
				}
				kept = await send(small);
			} catch (e) {
				problem = e instanceof Error ? e.message : String(e);
				return;
			} finally {
				busy = false;
			}
		}
		open = false;
		ondone(said, kept);
	}
</script>

<Dialog bind:open title={isNew ? 'Add an image' : 'Change the image'} mayClose={() => !busy}>
	<form onsubmit={submit} novalidate>
		{#if shown}<img src={shown} alt="" />{/if}
		<Input
			label="What it shows, for those who can't see it"
			bind:value={alt}
			maxlength={MAX_IMAGE_TEXT}
			spellcheck="true"
			autofocus
			disabled={busy}
			error={tried && !alt.trim() ? 'A few words are needed' : undefined}
		/>
		{#if problem}<p role="alert">That didn't work: {problem}.</p>{/if}
		<div class="actions">
			{#if !isNew}
				<Button
					onclick={() => {
						open = false;
						onremove();
					}}
				>
					Remove the image
				</Button>
			{/if}
			<span></span>
			<Button variant="quiet" disabled={busy} onclick={() => (open = false)}>Cancel</Button>
			<Button type="submit" variant="primary" disabled={busy}>
				{busy ? 'Adding it…' : isNew ? 'Add it' : 'Change it'}
			</Button>
		</div>
	</form>
</Dialog>

{#snippet preview()}
	<div style="display: flex; gap: 8px">
		<Button
			onclick={async () => {
				const blob = await (await fetch(calendar)).blob();
				Object.assign(sample, { open: true, image: new File([blob], 'calendar.webp') });
			}}
		>
			Add
		</Button>
		<Button
			onclick={() =>
				Object.assign(sample, { open: true, image: { src: calendar, alt: 'The calendar' } })}
		>
			Change
		</Button>
	</div>
	<Self
		bind:open={sample.open}
		image={sample.image}
		send={() => new Promise((_, fail) => setTimeout(() => fail(new Error('no connection')), 600))}
		ondone={() => undefined}
		onremove={() => undefined}
	/>
{/snippet}

<style>
	form {
		display: grid;
		gap: 16px;
	}

	img {
		justify-self: center;
		max-inline-size: 100%;
		max-block-size: min(280px, 40dvh);
		border-radius: var(--r-sm);
	}

	p {
		color: var(--danger);
		font: var(--type-ui);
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
