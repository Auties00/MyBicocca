<script lang="ts">
	import IconCheckCircle from '~icons/ph/check-circle-fill';
	import IconWarningCircle from '~icons/ph/warning-circle-fill';
	import IconX from '~icons/ph/x';
	import { fileIcon } from '#lib/features/course/components/icons.ts';
	import { classifyFile } from '#lib/features/course/files.ts';
	import { formatBytes } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import FileDrop from '#lib/ui/FileDrop.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';
	import { admitFiles, type AttachmentLimits, type AttachmentProblem } from '../forum.ts';
	import type { UploadState } from '../writes.ts';

	interface Existing {
		name: string;
		size: number;
	}

	interface Props {
		limits: AttachmentLimits;
		/** The files the post already has (when editing). */
		existing?: readonly Existing[];
		/** Names of the existing files to keep. */
		kept?: string[];
		files?: File[];
		/** Upload state of each new file while sending. */
		states?: readonly UploadState[];
		disabled?: boolean;
	}

	let {
		limits,
		existing = [],
		kept = $bindable([]),
		files = $bindable([]),
		states = [],
		disabled = false
	}: Props = $props();

	const id = $props.id();
	let problems = $state<AttachmentProblem[]>([]);

	const count = $derived(kept.length + files.length);
	const full = $derived(count >= limits.maxFiles);
	const hint = $derived(
		limits.maxBytes > 0
			? m.forum_attachments_limits({ count: limits.maxFiles, size: formatBytes(limits.maxBytes) })
			: m.forum_attachments_count_limit({ count: limits.maxFiles })
	);

	function add(list: File[]) {
		const result = admitFiles(list, count, limits);
		files = [...files, ...result.accepted];
		problems = result.problems;
	}

	function problemText(problem: AttachmentProblem): string {
		return problem.kind === 'too_big'
			? m.forum_attachment_too_big({ name: problem.name, size: formatBytes(problem.max) })
			: m.forum_attachment_too_many({ count: problem.max });
	}
</script>

{#snippet fileRow(name: string, size: number, state: UploadState | undefined, remove: () => void)}
	{@const Glyph = fileIcon(classifyFile(name, null))}
	<li class={['file', state]}>
		<Glyph class="kind" aria-hidden="true" />
		<span class="name">{name}</span>
		<span class="size">{formatBytes(size)}</span>
		{#if state === 'uploading'}
			<Spinner size={18} label={m.forum_attachment_uploading({ name })} />
		{:else if state === 'done'}
			<IconCheckCircle class="done" aria-label={m.forum_attachment_uploaded({ name })} role="img" />
		{:else if state === 'failed'}
			<IconWarningCircle
				class="failed"
				aria-label={m.forum_attachment_failed({ name })}
				role="img"
			/>
		{:else}
			<IconButton
				icon={IconX}
				size="sm"
				label={m.forum_attachment_remove({ name })}
				{disabled}
				onclick={remove}
			/>
		{/if}
	</li>
{/snippet}

<div class="attachments">
	<div class="head">
		<span class="label" id="{id}-label">{m.forum_attachments()}</span>
		{#if full}<span class="hint">{hint}</span>{/if}
	</div>

	{#if kept.length > 0 || files.length > 0}
		<ul class="files" aria-labelledby="{id}-label">
			{#each existing.filter((file) => kept.includes(file.name)) as file (file.name)}
				{@render fileRow(file.name, file.size, undefined, () => {
					kept = kept.filter((name) => name !== file.name);
					problems = [];
				})}
			{/each}
			{#each files as file, index (file)}
				{@render fileRow(file.name, file.size, states[index], () => {
					files = files.filter((other) => other !== file);
					problems = [];
				})}
			{/each}
		</ul>
	{/if}

	{#if !full}
		<FileDrop
			compact
			accept={undefined}
			multiple
			{disabled}
			{hint}
			labelledby="{id}-label"
			action={m.forum_attachments_pick()}
			onfiles={add}
		/>
	{/if}

	{#if problems.length > 0 && !disabled}
		<ul class="problems" role="alert">
			{#each problems as problem, index (index)}
				<li>
					<IconWarningCircle aria-hidden="true" />
					{problemText(problem)}
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.attachments {
		display: grid;
		gap: 8px;
	}

	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 4px 12px;
	}

	.label {
		font: var(--type-ui-strong);
	}

	.hint {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.files {
		display: grid;
		gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.file {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto auto;
		align-items: center;
		gap: 10px;
		min-block-size: 44px;
		padding: 4px 4px 4px 12px;
		border-radius: var(--r-sm);
		background: var(--surface-sunken);
		font: var(--type-ui);
	}

	.file :global(.kind) {
		inline-size: 20px;
		block-size: 20px;
		color: var(--text-muted);
	}

	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.size {
		color: var(--text-muted);
		font: var(--type-meta);
		font-variant-numeric: tabular-nums;
	}

	.file :global(.done),
	.file :global(.failed) {
		inline-size: 20px;
		block-size: 20px;
		margin-inline: 8px;
	}

	.file :global(.done) {
		color: var(--success);
	}

	.file :global(.failed) {
		color: var(--danger);
	}

	.uploading,
	.done {
		padding-inline-end: 10px;
	}

	.problems {
		display: grid;
		gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
		color: var(--danger);
		font: var(--type-meta);
	}

	.problems li {
		display: flex;
		align-items: flex-start;
		gap: 6px;
	}

	.problems :global(svg) {
		inline-size: 16px;
		block-size: 16px;
		flex-shrink: 0;
		margin-block-start: 1px;
	}
</style>
