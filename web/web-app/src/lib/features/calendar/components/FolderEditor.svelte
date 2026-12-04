<script lang="ts">
	import type { CalendarCatalog } from '#lib/features/calendars/catalog.ts';
	import { NAME_MAX } from '#lib/features/calendars/forms.ts';
	import { calendarName, type FolderEditing } from '#lib/features/calendars/manager.svelte.ts';
	import { calendarSwatch } from '#lib/features/calendars/sections.ts';
	import { m } from '#lib/paraglide/messages.js';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import CalendarCheck from './CalendarCheck.svelte';

	interface Props {
		editing: FolderEditing;
		catalog: CalendarCatalog;
		/** The form's id, which the sheet's Save button submits. */
		id: string;
		onsubmit: () => void;
	}

	let { editing, catalog, id, onsubmit }: Props = $props();

	const nameError = $derived(
		!editing.tried || editing.problem === null
			? undefined
			: editing.problem === 'required'
				? m.calendars_editor_name_required()
				: m.calendars_editor_name_too_long({ max: NAME_MAX })
	);

	const folderNames = $derived(new Map(catalog.folders.map((folder) => [folder.id, folder.name])));

	/** Where a calendar not ticked here is now, so moving it is a choice made knowingly. */
	function elsewhere(folderId: string | null): string | undefined {
		if (folderId === null || folderId === editing.folder?.id) return undefined;
		const name = folderNames.get(folderId);
		return name === undefined ? undefined : m.calendars_folder_now_in({ name });
	}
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
	<TextField
		label={m.calendars_editor_name()}
		bind:value={editing.form.name}
		error={nameError}
		maxlength={NAME_MAX}
		autocomplete="off"
		data-autofocus={editing.folder === null || undefined}
	/>
	<ListGroup
		title={m.calendars_folder_members()}
		description={m.calendars_folder_members_hint()}
		size="sm"
		level={3}
	>
		{#each catalog.calendars as entry (entry.id)}
			{@const member = editing.form.members.includes(entry.id)}
			{#snippet check()}
				<CalendarCheck
					swatch={calendarSwatch(entry)}
					checked={member}
					onchange={(checked) => editing.toggle(entry.id, checked)}
				/>
			{/snippet}
			<ListRow
				title={calendarName(entry)}
				description={member ? undefined : elsewhere(entry.folderId)}
				control={check}
				controlStart
			/>
		{/each}
	</ListGroup>
</form>

<style>
	.editor {
		display: grid;
		gap: 24px;
		padding-block-start: 4px;
	}
</style>
