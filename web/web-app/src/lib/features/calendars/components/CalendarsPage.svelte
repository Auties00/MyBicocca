<script lang="ts">
	import IconCalendarPlus from '~icons/ph/calendar-plus';
	import IconArchive from '~icons/ph/archive';
	import IconFolderSimplePlus from '~icons/ph/folder-simple-plus';
	import IconTrayArrowDown from '~icons/ph/tray-arrow-down';
	import IconTrayArrowUp from '~icons/ph/tray-arrow-up';
	import CalendarList from '#lib/features/calendar/components/CalendarList.svelte';
	import CalendarsSheet from '#lib/features/calendar/components/CalendarsSheet.svelte';
	import ManageCourses from '#lib/features/courseSelection/components/ManageCourses.svelte';
	import SectionPage from '#lib/features/settings/components/SectionPage.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import { CalendarsManager } from '../manager.svelte.ts';

	/* The list is the page itself: an editor opens alone, over it. */
	const manager = new CalendarsManager({ listed: false });
	let managing = $state(false);
</script>

<SectionPage title={m.calendars_title()} subtitle={m.calendars_settings_subtitle()}>
	{#snippet actions()}
		<Button variant="ghost" icon={IconFolderSimplePlus} onclick={() => manager.editFolder(null)}>
			{m.calendars_new_folder()}
		</Button>
		<Button variant="tonal" icon={IconCalendarPlus} onclick={() => manager.editCalendar(null)}>
			{m.calendars_new_calendar()}
		</Button>
	{/snippet}
	<div class="page">
		<CalendarList {manager} variant="page" onmanagecourses={() => (managing = true)} />
		{#if manager.loaded}
			<ListGroup title={m.calendars_transfer_title()} size="sm" level={2}>
				<ListRow
					title={m.calendars_import()}
					description={m.calendars_transfer_import_description()}
					icon={IconTrayArrowDown}
					data-transfer="import"
					onclick={manager.showImport}
				/>
				<ListRow
					title={m.calendars_export()}
					description={m.calendars_transfer_export_description()}
					icon={IconTrayArrowUp}
					data-transfer="export"
					onclick={() => manager.showExport()}
				/>
				<ListRow
					title={m.calendars_export_backup()}
					description={m.calendars_transfer_backup_description()}
					icon={IconArchive}
					onclick={() => manager.showExport({ format: 'backup' })}
				/>
			</ListGroup>
		{/if}
	</div>
</SectionPage>

<CalendarsSheet {manager} />
<ManageCourses bind:open={managing} />

<style>
	.page {
		display: grid;
		gap: var(--sp-5);
	}
</style>
