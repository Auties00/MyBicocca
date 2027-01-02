<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { lastOpen } from '#lib/ui/lastOpen.svelte.ts';
	import Overlay from '#lib/ui/Overlay.svelte';
	import type { CalendarController } from '../controller.svelte.ts';
	import { detailSubtitle, displayTitle, editionsLine } from '../format.ts';
	import EventDetail from './EventDetail.svelte';

	interface Props {
		ctl: CalendarController;
	}

	let { ctl }: Props = $props();

	const open = $derived(ctl.nav.eventId !== null && (ctl.selected !== undefined || ctl.missing));
	/* Closing lets go of the event at once: it stays until the sheet has left. */
	const shown = lastOpen(
		() => open,
		() => ({ event: ctl.selected, courses: ctl.modalPage === 'courses' })
	);
	const selected = $derived(shown.current.event);
	const courses = $derived(shown.current.courses);
</script>

<!-- The open event on phones (a bottom sheet) and tablets (a dialog). -->
<Overlay
	{open}
	onlyWhileShown
	instantEntrance={ctl.compact && ctl.view === 'week'}
	title={courses
		? m.calendar_course_picker_title()
		: selected
			? displayTitle(selected)
			: m.calendar_detail_title_fallback()}
	titleLang={!courses && selected ? 'it' : undefined}
	subtitle={courses ? editionsLine(ctl.editions) : selected ? detailSubtitle(selected) : undefined}
	onback={courses ? () => (ctl.modalPage = 'event') : undefined}
	onclose={() => ctl.close()}
>
	{#if selected}
		<EventDetail event={selected} courses={ctl.data.courses} bind:page={ctl.modalPage} />
	{:else}
		<p class="gone">{m.calendar_event_gone()}</p>
	{/if}
</Overlay>

<style>
	.gone {
		color: var(--text-muted);
	}
</style>
