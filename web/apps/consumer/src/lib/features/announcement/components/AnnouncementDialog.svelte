<script lang="ts">
	import { page } from '$app/state';
	import { sanitizeHtml } from '#lib/format/html.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Prose from '#lib/ui/Prose.svelte';
	import { OpenAnnouncement } from '../announcement.svelte.ts';

	const announcement = new OpenAnnouncement();
	/** Nothing gets between a student and a quiz that is being timed. */
	const busy = $derived(page.route.id?.includes('/attempt/') === true);

	void announcement.look();
</script>

<svelte:document
	onvisibilitychange={() => {
		if (!document.hidden) void announcement.look();
	}}
/>

<!-- However it is closed, it was read. -->
<Dialog
	bind:open={() => announcement.open && !busy, (open) => !open && announcement.close()}
	title={announcement.current?.title ?? ''}
>
	{#if announcement.current}
		<div class="text">
			<Prose>
				<!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitized by sanitizeHtml -->
				{@html sanitizeHtml(announcement.current.html)}
			</Prose>
		</div>
	{/if}
	{#snippet footer()}
		<Button variant="solid" onclick={() => announcement.close()}>{m.ui_ok()}</Button>
	{/snippet}
</Dialog>

<style>
	/* A long text fades out before it reaches the title and the button, over the dialog's own edges. */
	.text::before,
	.text::after {
		position: sticky;
		display: block;
		content: '';
		pointer-events: none;
	}

	.text::before {
		inset-block-start: -16px;
		block-size: 16px;
		margin-block-start: -16px;
		background: linear-gradient(var(--surface-raised) 25%, transparent);
	}

	.text::after {
		inset-block-end: -24px;
		block-size: 24px;
		margin-block-end: -24px;
		background: linear-gradient(transparent, var(--surface-raised) 75%);
	}
</style>
