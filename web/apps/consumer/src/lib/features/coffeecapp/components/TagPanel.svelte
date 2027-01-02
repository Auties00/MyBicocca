<!-- The linked key fob: its code, and changing or removing it; or the way to link one. -->
<script lang="ts">
	import IconNfc from '~icons/ph/contactless-payment';
	import IconPlus from '~icons/ph/plus';
	import IconSwap from '~icons/ph/arrows-left-right';
	import IconTrash from '~icons/ph/trash';
	import type { SessionScope } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { unlinkTag } from '../api.ts';
	import { invalidateAccount } from '../session.ts';
	import { describeError } from '../errors.ts';
	import { formatTagUid } from '../model.ts';
	import LinkTagDialog from './LinkTagDialog.svelte';
	import Panel from './Panel.svelte';

	interface Props {
		scope: SessionScope;
		tagUid: string | null;
		/** The link has ended: the tag stands, with nothing to do with it. */
		ended: boolean;
		/** It has the page to itself, whose title names it. */
		alone?: boolean;
	}

	let { scope, tagUid, ended, alone = false }: Props = $props();

	let linkDialog = $state<LinkTagDialog>();
	let unlinkOpen = $state(false);

	/** Opens the link dialog, as the search's "Link tag" action does. */
	export function link() {
		linkDialog?.show();
	}
</script>

<Panel id="tag" title={m.coffeecapp_tag()} {alone}>
	{#if tagUid}
		<div class="tag">
			<span class="glyph" aria-hidden="true"><IconNfc /></span>
			<div>
				<p class="title">{m.coffeecapp_tag_linked()}</p>
				<p class="code">{formatTagUid(tagUid)}</p>
			</div>
		</div>
		{#if !ended}
			<div class="actions">
				<Button variant="tonal" size="sm" icon={IconSwap} onclick={link}
					>{m.coffeecapp_tag_change()}</Button
				>
				<Button variant="ghost" size="sm" icon={IconTrash} onclick={() => (unlinkOpen = true)}
					>{m.coffeecapp_unlink_tag()}</Button
				>
			</div>
		{/if}
	{:else}
		<EmptyState
			size="panel"
			icon={IconNfc}
			title={m.coffeecapp_tag_none()}
			body={m.coffeecapp_tag_none_body()}
		>
			{#snippet action()}
				{#if !ended}
					<Button variant="tonal" icon={IconPlus} onclick={link}>{m.coffeecapp_link_tag()}</Button>
				{/if}
			{/snippet}
		</EmptyState>
	{/if}
</Panel>

<LinkTagDialog bind:this={linkDialog} {scope} currentUid={tagUid} />

<ConfirmDialog
	open={unlinkOpen}
	title={m.coffeecapp_unlink_tag_title()}
	message={m.coffeecapp_unlink_tag_message()}
	confirmLabel={m.coffeecapp_unlink_tag()}
	tone="danger"
	errorMessage={(error) => describeError(error)}
	onconfirm={async () => {
		if (!tagUid) return;
		await unlinkTag(scope, tagUid);
		unlinkOpen = false;
		toast.success(m.coffeecapp_tag_removed());
		invalidateAccount(scope);
	}}
	oncancel={() => (unlinkOpen = false)}
/>

<style>
	.tag {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
	}

	p {
		margin: 0;
		color: var(--text-muted);
	}

	.title {
		color: var(--text);
		font-weight: 600;
	}

	.code {
		font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
		letter-spacing: 0.04em;
	}

	.glyph {
		display: inline-grid;
		flex: none;
		place-items: center;
		inline-size: 40px;
		block-size: 40px;
		border-radius: var(--r-md);
		background: var(--container);
		color: var(--on-container);
		font-size: 1.25rem;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
	}
</style>
