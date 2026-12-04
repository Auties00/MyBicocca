<script lang="ts">
	import IconCalendarPlus from '~icons/ph/calendar-plus';
	import IconFolderSimplePlus from '~icons/ph/folder-simple-plus';
	import IconTrash from '~icons/ph/trash';
	import IconTrayArrowDown from '~icons/ph/tray-arrow-down';
	import IconTrayArrowUp from '~icons/ph/tray-arrow-up';
	import { beforeNavigate } from '$app/navigation';
	import { calendarName, type CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import CalendarEditor from './CalendarEditor.svelte';
	import CalendarList from './CalendarList.svelte';
	import ExportDialog from './ExportDialog.svelte';
	import FolderEditor from './FolderEditor.svelte';
	import ImportDialog from './ImportDialog.svelte';

	interface Props {
		manager: CalendarsManager;
		/** Opens the course selection, from the lessons' calendar. */
		onmanagecourses?: () => void;
	}

	let { manager, onmanagecourses }: Props = $props();

	const formId = $props.id();

	const page = $derived(manager.page);
	const editing = $derived(page.kind === 'list' ? undefined : page.editing);

	const title = $derived.by(() => {
		if (page.kind === 'list') return m.calendars_title();
		if (page.kind === 'folder') {
			return page.editing.folder ? m.calendars_folder_edit() : m.calendars_new_folder();
		}
		const entry = page.editing.entry;
		if (!entry) return m.calendars_new_calendar();
		return entry.calendar ? m.calendars_editor_edit() : calendarName(entry);
	});

	const subtitle = $derived.by(() => {
		if (page.kind === 'calendar' && page.editing.entry?.calendar) {
			return page.editing.entry.calendar.name;
		}
		if (page.kind === 'calendar' && page.editing.entry) return m.calendars_university();
		if (page.kind === 'folder') return page.editing.folder?.name;
		return undefined;
	});

	/** What can be deleted from the editor on screen. */
	const deletable = $derived(
		page.kind === 'calendar'
			? page.editing.entry?.editable === true
			: page.kind === 'folder' && page.editing.folder !== null
	);

	/** The dialog asking whether to drop the editor's changes, and what follows if so. */
	let discarding = $state(false);
	let afterDiscard: 'close' | 'back' = 'close';

	function confirmDiscard(next: 'close' | 'back'): boolean {
		if (!editing?.dirty) return true;
		afterDiscard = next;
		discarding = true;
		return false;
	}

	/** Whether it may close now; an editor with changes asks first. */
	function mayClose(): boolean {
		if (editing?.saving) return false;
		return confirmDiscard('close');
	}

	function back() {
		if (confirmDiscard('back')) manager.back();
	}

	/* Cancel leaves the editor the way back does: to the list, or out where there is none. */
	function cancel() {
		if (manager.listed) back();
		else if (mayClose()) manager.open = false;
	}

	function askDelete() {
		if (page.kind === 'calendar' && page.editing.entry) {
			manager.askDeleteCalendar(page.editing.entry.id);
		} else if (page.kind === 'folder' && page.editing.folder) {
			manager.askDeleteFolder(page.editing.folder.id);
		}
	}

	/* Back and typed addresses ask too; closing the tab gets the browser's own prompt. */
	beforeNavigate((navigation) => {
		if (!manager.open || !editing?.dirty) return;
		navigation.cancel();
		if (navigation.type !== 'leave') {
			afterDiscard = 'close';
			discarding = true;
		}
	});

	const pending = $derived(manager.pendingDelete);
	const deleteName = $derived(
		pending?.kind === 'calendar'
			? calendarName(pending.entry)
			: pending?.kind === 'folder'
				? pending.folder.name
				: ''
	);
</script>

<Overlay
	bind:open={manager.open}
	{title}
	{subtitle}
	onback={page.kind !== 'list' && manager.listed ? back : undefined}
	dismissible={!editing?.saving}
	onbeforeclose={mayClose}
>
	{#snippet actions()}
		{#if deletable}
			<IconButton icon={IconTrash} label={m.calendars_delete()} onclick={askDelete} />
		{:else if page.kind === 'list'}
			<IconButton
				icon={IconTrayArrowDown}
				label={m.calendars_import()}
				onclick={manager.showImport}
			/>
			<IconButton
				icon={IconTrayArrowUp}
				label={m.calendars_export()}
				onclick={() => manager.showExport()}
			/>
		{/if}
	{/snippet}
	{#if manager.open}
		{#if page.kind === 'list'}
			<CalendarList {manager} variant="sheet" {onmanagecourses} />
		{:else if page.kind === 'calendar'}
			<CalendarEditor
				editing={page.editing}
				folders={manager.catalog.folders}
				id={formId}
				onsubmit={() => void manager.save()}
			/>
		{:else}
			<FolderEditor
				editing={page.editing}
				catalog={manager.catalog}
				id={formId}
				onsubmit={() => void manager.save()}
			/>
		{/if}
	{/if}
	{#snippet footer()}
		{#if page.kind === 'list'}
			<Button variant="ghost" icon={IconFolderSimplePlus} onclick={() => manager.editFolder(null)}>
				{m.calendars_new_folder()}
			</Button>
			<Button variant="tonal" icon={IconCalendarPlus} onclick={() => manager.editCalendar(null)}>
				{m.calendars_new_calendar()}
			</Button>
		{:else}
			<Button variant="ghost" disabled={editing?.saving} onclick={cancel}>
				{m.ui_cancel()}
			</Button>
			<Button
				variant="solid"
				type="submit"
				form={formId}
				loading={editing?.saving}
				disabled={editing?.idle}
			>
				{m.calendars_save()}
			</Button>
		{/if}
	{/snippet}
</Overlay>

<ImportDialog {manager} />
<ExportDialog {manager} />

<ConfirmDialog
	bind:open={discarding}
	title={m.calendars_discard_title()}
	message={m.calendars_discard_body()}
	confirmLabel={m.calendars_discard_confirm()}
	cancelLabel={m.calendars_discard_keep()}
	tone="danger"
	onconfirm={() => {
		if (afterDiscard === 'back') manager.back();
		else manager.open = false;
	}}
/>

<ConfirmDialog
	bind:open={manager.deleting}
	title={pending?.kind === 'folder'
		? m.calendars_folder_delete_title({ name: deleteName })
		: m.calendars_delete_title({ name: deleteName })}
	message={pending?.kind === 'folder'
		? m.calendars_folder_delete_body()
		: pending?.kind === 'calendar' && pending.events > 0
			? m.calendars_delete_body({ count: pending.events })
			: m.calendars_delete_body_empty()}
	confirmLabel={pending?.kind === 'folder'
		? m.calendars_folder_delete_confirm()
		: m.calendars_delete_confirm()}
	tone="danger"
	onconfirm={manager.confirmDelete}
/>
