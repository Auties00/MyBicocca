<script lang="ts">
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconTrayArrowDown from '~icons/ph/tray-arrow-down';
	import IconTrayArrowUp from '~icons/ph/tray-arrow-up';
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { entryName } from '#lib/features/calendars/labels.ts';
	import { calendarName as cleanName } from '#lib/features/calendars/link.ts';
	import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import { keepPendingCalendar } from '#lib/features/calendars/pending.ts';
	import { entrySwatch } from '#lib/features/calendars/tree.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import CalendarLinkForm from './CalendarLinkForm.svelte';
	import CalendarList from './CalendarList.svelte';
	import ColorPicker from './ColorPicker.svelte';
	import ExportFoot from './ExportFoot.svelte';
	import ExportPane from './ExportPane.svelte';
	import FollowProgramme from './FollowProgramme.svelte';
	import ShareDialog from './ShareDialog.svelte';

	interface Props {
		manager: CalendarsManager;
		/** Opens a pasted calendar link's preview; elsewhere than the calendar it opens there. */
		onimport?: (fragment: string) => void;
		/** Opens the course selection of a career, from its lessons. */
		onmanagecourses?: (careerId: number) => void;
	}

	let { manager, onmanagecourses, onimport }: Props = $props();

	const formId = $props.id();

	const busy = $derived(manager.page === 'export' && manager.exports?.preparing === true);

	function openLink(fragment: string) {
		/* Done with the sheet: the calendar opens on the page. */
		manager.open = false;
		if (onimport) {
			onimport(fragment);
		} else {
			keepPendingCalendar(fragment);
			void goto(resolve('/(app)/calendar'));
		}
	}

	/* Renaming an external calendar: the field starts from its name. */
	let name = $state('');
	let renameTried = $state(false);
	const nameProblem = $derived(cleanName(name) === '' ? m.calendars_editor_name_required() : null);

	$effect(() => {
		if (!manager.renaming) return;
		untrack(() => {
			name = manager.pending?.name ?? '';
			renameTried = false;
		});
	});

	async function rename(event: SubmitEvent) {
		event.preventDefault();
		renameTried = true;
		if (nameProblem !== null) return;
		if (await manager.rename(name)) manager.renaming = false;
	}

	const pending = $derived(manager.pending);
	const colorEntry = $derived(manager.colorEntry);
</script>

{#snippet listActions()}
	<IconButton icon={IconTrayArrowDown} label={m.calendars_import()} onclick={manager.showImport} />
	<IconButton
		icon={IconTrayArrowUp}
		label={m.calendars_export()}
		onclick={() => manager.showExport()}
	/>
{/snippet}

<!-- One window: importing and exporting are pages of it, with the way back to the list. -->
<Overlay
	bind:open={manager.open}
	page={manager.page}
	title={manager.page === 'import'
		? m.calendars_import_title()
		: manager.page === 'export'
			? m.calendars_export_title()
			: m.calendars_title()}
	actions={manager.page === 'list' ? listActions : undefined}
	onback={manager.page === 'list' || busy ? undefined : manager.showList}
	dismissible={!busy}
	onlyWhileShown
>
	{#if manager.page === 'import'}
		<div class="form">
			<p class="note">{m.calendars_import_body()}</p>
			<CalendarLinkForm id="{formId}-import" onopen={openLink} />
		</div>
	{:else if manager.page === 'export'}
		<ExportPane {manager} />
	{:else}
		<CalendarList {manager} variant="sheet" {onmanagecourses} />
	{/if}
	{#snippet footer()}
		{#if manager.page === 'import'}
			<Button variant="ghost" onclick={manager.pageDone}>{m.ui_cancel()}</Button>
			<Button variant="solid" type="submit" form="{formId}-import">
				{m.calendars_import_open()}
			</Button>
		{:else if manager.page === 'export'}
			<ExportFoot {manager} />
		{:else}
			<Button variant="tonal" icon={IconGraduationCap} onclick={manager.followProgramme}>
				{m.calendars_follow_programme()}
			</Button>
		{/if}
	{/snippet}
</Overlay>

<FollowProgramme {manager} />

<Overlay
	bind:open={manager.renaming}
	title={m.calendars_rename()}
	subtitle={pending?.name}
	size="sm"
>
	<form id="{formId}-rename" class="form" onsubmit={rename}>
		<TextField
			label={m.calendars_editor_name()}
			bind:value={name}
			maxlength={80}
			error={renameTried ? (nameProblem ?? undefined) : undefined}
		/>
	</form>
	{#snippet footer()}
		<Button variant="ghost" onclick={() => (manager.renaming = false)}>{m.ui_cancel()}</Button>
		<Button variant="solid" type="submit" form="{formId}-rename">{m.calendars_save()}</Button>
	{/snippet}
</Overlay>

<Overlay
	bind:open={manager.coloring}
	title={m.calendars_color()}
	subtitle={colorEntry ? entryName(colorEntry) : undefined}
	size="sm"
>
	{#if colorEntry}
		<ColorPicker
			label={m.calendars_editor_color()}
			value={colorEntry.colorKey}
			none={{
				label:
					colorEntry.source === 'lesson' ? m.calendars_color_course() : m.calendars_color_default(),
				swatch: entrySwatch({ source: colorEntry.source, colorKey: null })
			}}
			onchange={(key) => {
				manager.setColor(colorEntry.id, key);
				manager.coloring = false;
			}}
		/>
	{/if}
</Overlay>

<ShareDialog {manager} />

<style>
	.form {
		display: grid;
		gap: var(--sp-4);
	}

	.note {
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}
</style>
