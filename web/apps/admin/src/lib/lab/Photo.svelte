<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Item } from '@mybicocca/lab-server/protocol';
	import IconCamera from '~icons/material-symbols/photo-camera-outline';
	import Button from '#lib/ui/Button.svelte';
	import { ApiError } from '#lib/api.ts';
	import { demoLab } from './demo.ts';
	import type { Lab } from './lab.ts';
	import { shrink } from './photo.ts';
	import Self from './Photo.svelte';

	let { lab, beacon }: { lab: Lab; beacon: Item<'beacon'> } = $props();

	const { venue, api, readonly } = $derived(lab);

	let input = $state<HTMLInputElement>();
	let sending = $state(false);
	let error = $state<string>();
	let broken = $state<string>();

	const set = (photo: string | null) =>
		venue.edit([{ op: 'set', kind: 'beacon', id: beacon.id, fields: { photo } }]);

	async function send(file: File | undefined) {
		if (!file) return;
		sending = true;
		error = undefined;
		try {
			const { sha, photo } = await shrink(file);
			await api.putPhoto(sha, photo);
			broken = undefined;
			set(sha);
		} catch (e) {
			error =
				e instanceof ApiError
					? `The photo wasn't saved: ${e.message}`
					: "This file can't be read as a photo";
		} finally {
			sending = false;
		}
	}
</script>

{#if beacon.fields.photo && broken !== beacon.fields.photo}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a file on the server, not a page -->
	<a href={api.photoUrl(beacon.fields.photo)} target="_blank" rel="noopener">
		<img
			src={api.photoUrl(beacon.fields.photo)}
			alt="Where {beacon.fields.label} is"
			onerror={() => (broken = beacon.fields.photo ?? undefined)}
		/>
	</a>
{:else if beacon.fields.photo}
	<p>The photo hasn't been uploaded from the phone yet.</p>
{/if}
{#if !readonly}
	<div class="actions">
		<Button icon={IconCamera} disabled={sending} onclick={() => input?.click()}>
			{sending ? 'Saving the photo…' : beacon.fields.photo ? 'Replace the photo' : 'Add a photo'}
		</Button>
		{#if beacon.fields.photo}
			<Button variant="quiet" onclick={() => set(null)}>Remove</Button>
		{/if}
		<input
			bind:this={input}
			type="file"
			accept="image/*"
			hidden
			onchange={(e) => {
				void send(e.currentTarget.files?.[0]);
				e.currentTarget.value = '';
			}}
		/>
	</div>
{/if}
{#if error}<p class="error" role="alert">{error}.</p>{/if}

{#snippet preview()}
	{@const b1 = { kind: 'beacon', id: 'b1', rev: 1, fields: { label: 'B1', status: 'mounted' } }}
	<Self lab={demoLab()} beacon={b1 as Item<'beacon'>} />
{/snippet}

<style>
	img {
		inline-size: 100%;
		max-block-size: 220px;
		border-radius: var(--r-sm);
		object-fit: cover;
	}

	.actions {
		display: flex;
		gap: 4px;
	}

	p {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.error {
		color: var(--danger);
	}
</style>
