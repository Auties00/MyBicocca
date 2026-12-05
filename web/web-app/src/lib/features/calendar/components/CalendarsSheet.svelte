<script lang="ts">
	import IconFolderSimplePlus from '~icons/ph/folder-simple-plus';
	import IconLink from '~icons/ph/link';
	import IconScan from '~icons/ph/scan';
	import IconTrayArrowDown from '~icons/ph/tray-arrow-down';
	import IconTrayArrowUp from '~icons/ph/tray-arrow-up';
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { entryName } from '#lib/features/calendars/labels.ts';
	import { keepPendingFolder } from '#lib/features/calendars/pending.ts';
	import { folderName as cleanName, linkFragment } from '#lib/features/calendars/link.ts';
	import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import { entrySwatch } from '#lib/features/calendars/tree.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { canScanQr } from '#lib/qr/camera.ts';
	import QrScanner from '#lib/qr/QrScanner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import CalendarList from './CalendarList.svelte';
	import ColorPicker from './ColorPicker.svelte';
	import ExportDialog from './ExportDialog.svelte';
	import NewFolder from './NewFolder.svelte';
	import ShareDialog from './ShareDialog.svelte';

	interface Props {
		manager: CalendarsManager;
		/** Opens a pasted folder link's preview; elsewhere than the calendar it opens there. */
		onimport?: (fragment: string) => void;
		/** Opens the course selection of a career, from its lessons. */
		onmanagecourses?: (careerId: number) => void;
	}

	let { manager, onmanagecourses, onimport }: Props = $props();

	const formId = $props.id();

	/* Importing takes a pasted link or a scan of its QR code. */
	let importing = $state(false);
	let pasted = $state('');
	let pasteTried = $state(false);
	let canScan = $state(false);
	let scanning = $state(false);
	const pastedFragment = $derived(linkFragment(pasted));

	function showImport() {
		manager.open = false;
		pasted = '';
		pasteTried = false;
		importing = true;
		void canScanQr().then((available) => (canScan = available));
	}

	function scanned(raw: string) {
		scanning = false;
		pasted = raw.trim();
		openLink();
	}

	function openPasted(event: SubmitEvent) {
		event.preventDefault();
		openLink();
	}

	/* A code that isn't a folder link stays in the field, with the error under it. */
	function openLink() {
		pasteTried = true;
		if (pastedFragment === null) return;
		importing = false;
		if (onimport) {
			onimport(pastedFragment);
		} else {
			keepPendingFolder(pastedFragment);
			void goto(resolve('/(app)/calendar'));
		}
	}

	/* Renaming a folder the user made: the field starts from its name. */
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

<Overlay bind:open={manager.open} title={m.calendars_title()}>
	{#snippet actions()}
		<IconButton icon={IconTrayArrowDown} label={m.calendars_import()} onclick={showImport} />
		<IconButton
			icon={IconTrayArrowUp}
			label={m.calendars_export()}
			onclick={() => manager.showExport()}
		/>
	{/snippet}
	{#if manager.open}
		<CalendarList {manager} variant="sheet" {onmanagecourses} />
	{/if}
	{#snippet footer()}
		<Button variant="tonal" icon={IconFolderSimplePlus} onclick={manager.newFolder}>
			{m.calendars_new_folder()}
		</Button>
	{/snippet}
</Overlay>

<NewFolder {manager} />

<Overlay bind:open={importing} title={m.calendars_import_title()} size="sm">
	<form id="{formId}-import" class="form" onsubmit={openPasted}>
		<p class="note">{m.calendars_import_body()}</p>
		<TextField
			label={m.calendars_import_link()}
			icon={IconLink}
			bind:value={pasted}
			placeholder="https://web.mybicocca.it/cartella#…"
			error={pasteTried && pastedFragment === null ? m.calendars_import_link_invalid() : undefined}
			autocomplete="off"
			spellcheck={false}
		/>
		{#if canScan}
			<Button variant="ghost" icon={IconScan} onclick={() => (scanning = true)}>
				{m.calendars_import_scan()}
			</Button>
		{/if}
	</form>
	{#snippet footer()}
		<Button variant="ghost" onclick={() => (importing = false)}>{m.ui_cancel()}</Button>
		<Button variant="solid" type="submit" form="{formId}-import">
			{m.calendars_import_open()}
		</Button>
	{/snippet}
</Overlay>

{#if scanning}
	<QrScanner
		title={m.calendars_import_scanner_title()}
		hint={m.calendars_import_scanner_hint()}
		manualLabel={m.calendars_import_paste()}
		onscan={scanned}
		onclose={() => (scanning = false)}
	/>
{/if}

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
<ExportDialog {manager} />

<ConfirmDialog
	bind:open={manager.deleting}
	title={m.calendars_folder_delete_title({ name: pending?.name ?? '' })}
	message={m.calendars_folder_delete_body()}
	confirmLabel={m.calendars_folder_delete_confirm()}
	tone="danger"
	onconfirm={manager.confirmDelete}
/>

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
