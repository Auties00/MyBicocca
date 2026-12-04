<script lang="ts">
	import { NAME_MAX } from '#lib/features/calendars/forms.ts';
	import type { CalendarEditing } from '#lib/features/calendars/manager.svelte.ts';
	import type { CalendarFolder } from '#lib/features/calendars/model.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Select from '#lib/ui/Select.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { sourceSwatches } from '../palette.ts';
	import ColorPicker from './ColorPicker.svelte';

	interface Props {
		editing: CalendarEditing;
		folders: readonly CalendarFolder[];
		/** The form's id, which the sheet's Save button submits. */
		id: string;
		onsubmit: () => void;
	}

	let { editing, folders, id, onsubmit }: Props = $props();

	const entry = $derived(editing.entry);
	/* A university calendar has no content of its own: only how it looks is the user's. */
	const university = $derived(entry !== null && entry.calendar === null);

	const nameError = $derived(
		!editing.tried || editing.problem === null
			? undefined
			: editing.problem === 'required'
				? m.calendars_editor_name_required()
				: m.calendars_editor_name_too_long({ max: NAME_MAX })
	);

	/* Without a colour of its own, a calendar shows as it does by default. */
	const none = $derived(
		entry?.source && entry.source !== 'lesson'
			? { label: m.calendars_color_default(), swatch: sourceSwatches[entry.source] }
			: { label: m.calendars_color_course(), swatch: null }
	);

	const folderOptions = $derived([
		{ value: '', label: m.calendars_editor_no_folder() },
		...folders.map((folder) => ({ value: folder.id, label: folder.name }))
	]);
</script>

<form
	{id}
	class="editor"
	novalidate
	onsubmit={(event) => {
		event.preventDefault();
		onsubmit();
	}}
>
	{#if university}
		<p class="note">{m.calendars_editor_system()}</p>
	{:else}
		<TextField
			label={m.calendars_editor_name()}
			bind:value={editing.form.name}
			error={nameError}
			maxlength={NAME_MAX}
			autocomplete="off"
			data-autofocus={entry === null || undefined}
		/>
	{/if}
	{#if entry?.recolorable === false}
		<div class="fixed">
			<span class="label">{m.calendars_editor_color()}</span>
			<p class="note">{m.calendars_editor_exam_color()}</p>
		</div>
	{:else}
		<ColorPicker label={m.calendars_editor_color()} bind:value={editing.form.colorKey} {none} />
	{/if}
	{#if folders.length > 0}
		<Select
			label={m.calendars_editor_folder()}
			options={folderOptions}
			value={editing.form.folderId ?? ''}
			onchange={(value) => (editing.form.folderId = value || null)}
		/>
	{/if}
</form>

<style>
	.editor {
		display: grid;
		gap: 24px;
		padding-block-start: 4px;
	}

	.note {
		max-inline-size: 60ch;
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}

	.fixed {
		display: grid;
		gap: 6px;
	}

	.label {
		font: var(--type-ui-strong);
	}
</style>
