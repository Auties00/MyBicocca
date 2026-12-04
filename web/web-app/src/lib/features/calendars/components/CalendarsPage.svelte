<script lang="ts">
	import IconCalendarPlus from '~icons/ph/calendar-plus';
	import IconFolderSimplePlus from '~icons/ph/folder-simple-plus';
	import CalendarList from '#lib/features/calendar/components/CalendarList.svelte';
	import CalendarsSheet from '#lib/features/calendar/components/CalendarsSheet.svelte';
	import ManageCourses from '#lib/features/courseSelection/components/ManageCourses.svelte';
	import SectionPage from '#lib/features/settings/components/SectionPage.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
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
	<CalendarList {manager} variant="page" onmanagecourses={() => (managing = true)} />
</SectionPage>

<CalendarsSheet {manager} />
<ManageCourses bind:open={managing} />
