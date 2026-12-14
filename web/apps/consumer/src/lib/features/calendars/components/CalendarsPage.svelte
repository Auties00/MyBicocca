<script lang="ts">
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconTrayArrowUp from '~icons/ph/tray-arrow-up';
	import CalendarList from '#lib/features/calendar/components/CalendarList.svelte';
	import CalendarsSheet from '#lib/features/calendar/components/CalendarsSheet.svelte';
	import ManageCourses from '#lib/features/courseSelection/components/ManageCourses.svelte';
	import SectionPage from '#lib/features/settings/components/SectionPage.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import { CalendarsManager } from '../manager.svelte.ts';

	const manager = new CalendarsManager();
	let managing = $state(false);
	let managedCareer = $state<number>();
</script>

<SectionPage title={m.calendars_title()} subtitle={m.calendars_settings_subtitle()}>
	{#snippet actions()}
		<Button variant="ghost" icon={IconTrayArrowUp} onclick={() => manager.showExport()}>
			{m.calendars_export()}
		</Button>
		<Button variant="tonal" icon={IconGraduationCap} onclick={manager.followProgramme}>
			{m.calendars_follow_programme()}
		</Button>
	{/snippet}
	<CalendarList
		{manager}
		variant="page"
		onmanagecourses={(careerId) => {
			managedCareer = careerId;
			managing = true;
		}}
	/>
</SectionPage>

<CalendarsSheet {manager} />
<ManageCourses bind:open={managing} careerId={managedCareer} />
