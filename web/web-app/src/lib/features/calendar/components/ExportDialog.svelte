<script lang="ts">
	import IconCheck from '~icons/ph/check';
	import IconDownloadSimple from '~icons/ph/download-simple';
	import IconLock from '~icons/ph/lock-simple';
	import IconInfo from '~icons/ph/info';
	import IconShare from '~icons/ph/share-network';
	import {
		snapshotDates,
		type ExportFile,
		type SnapshotRange
	} from '#lib/features/calendars/exporter.ts';
	import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import { calendarSwatch } from '#lib/features/calendars/sections.ts';
	import { sharesFiles, type ExportFormat } from '#lib/features/calendars/transfer.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import RadioGroup from '#lib/ui/RadioGroup.svelte';
	import Select from '#lib/ui/Select.svelte';
	import { compact } from '#lib/ui/media.ts';
	import { clock } from '../clock.svelte.ts';
	import { dayMonth, monthYearInline } from '../format.ts';
	import CalendarCheck from './CalendarCheck.svelte';

	interface Props {
		manager: CalendarsManager;
	}

	let { manager }: Props = $props();

	const exports = $derived(manager.exports);
	const busy = $derived(exports?.preparing === true);
	/* Phones hand the file to an app; elsewhere it is saved to the downloads. */
	const shareable = $derived(compact.current && sharesFiles());

	const formats = [
		{
			value: 'ics' as const,
			label: m.calendars_export_format_ics(),
			description: m.calendars_export_format_ics_description()
		},
		{
			value: 'share' as const,
			label: m.calendars_export_format_share(),
			description: m.calendars_export_format_share_description()
		},
		{
			value: 'backup' as const,
			label: m.calendars_export_format_backup(),
			description: m.calendars_export_format_backup_description()
		}
	];

	const ranges = $derived.by(() => {
		const today = clock.now.date;
		const until = (range: SnapshotRange) => dayMonth(snapshotDates(range, today).last);
		return [
			{
				value: 'semester' as const,
				label: m.calendars_export_range_semester({ date: until('semester') })
			},
			{
				value: 'three-months' as const,
				label: m.calendars_export_range_three({ date: until('three-months') })
			},
			{
				value: 'six-months' as const,
				label: m.calendars_export_range_six({ date: until('six-months') })
			}
		];
	});

	const layouts = [
		{
			value: 'separate' as const,
			label: m.calendars_export_layout_separate(),
			description: m.calendars_export_layout_separate_description()
		},
		{
			value: 'single' as const,
			label: m.calendars_export_layout_single(),
			description: m.calendars_export_layout_single_description()
		}
	];

	const university = $derived(
		exports?.choices.filter((choice) => choice.entry.source !== null) ?? []
	);
	const own = $derived(exports?.choices.filter((choice) => choice.entry.source === null) ?? []);

	const missing = $derived.by(() => {
		if (!exports?.partial) return '';
		const lines: string[] = [];
		if (exports.failedMonths.length > 0) {
			const months = exports.failedMonths.map((month) => monthYearInline(`${month}-01`));
			lines.push(m.calendars_export_partial_months({ months: months.join(', ') }));
		}
		if (exports.examsFailed) lines.push(m.calendars_export_partial_exams());
		return [...lines, m.calendars_export_partial_retry()].join(' ');
	});

	async function run(how: 'download' | 'share') {
		if (await exports?.run(how)) manager.exporting = false;
	}

	function save(file: ExportFile) {
		if (exports?.save(file)) manager.exporting = false;
	}
</script>

{#snippet choices(list: NonNullable<typeof exports>['choices'], title: string)}
	{#if exports && list.length > 0}
		<ListGroup {title} size="sm" level={3}>
			{#each list as choice (choice.entry.id)}
				{#snippet check()}
					<CalendarCheck
						swatch={calendarSwatch(choice.entry)}
						checked={exports.selected.includes(choice.entry.id)}
						disabled={busy}
						onchange={(on) => exports.toggle(choice.entry.id, on)}
					/>
				{/snippet}
				<ListRow
					title={choice.name}
					description={choice.events === null
						? m.calendars_export_snapshot_row()
						: m.calendars_export_event_count({ count: choice.events })}
					control={check}
					controlStart
				/>
			{/each}
		</ListGroup>
	{/if}
{/snippet}

<Overlay bind:open={manager.exporting} title={m.calendars_export_title()} dismissible={!busy}>
	{#if manager.exporting && exports && exports.ready.length > 0}
		<!-- Several files: the browser saves each on a tap of its own. -->
		<div class="group">
			<p class="note">{m.calendars_export_ready()}</p>
			<ListGroup size="sm" label={m.calendars_export_layout()}>
				{#each exports.ready as file (file.name)}
					{@const done = exports.saved.includes(file.name)}
					{#snippet actions()}
						<Button
							variant={done ? 'ghost' : 'tonal'}
							size="sm"
							icon={done ? IconCheck : IconDownloadSimple}
							onclick={() => save(file)}
						>
							{done ? m.calendars_export_file_saved() : m.calendars_export_file_save()}
						</Button>
					{/snippet}
					<ListRow title={file.name} {actions} />
				{/each}
			</ListGroup>
		</div>
	{:else if manager.exporting && exports}
		<div class="export">
			<RadioGroup
				label={m.calendars_export_format()}
				variant="cards"
				bind:value={
					() => exports.format,
					(format: ExportFormat | undefined) => (exports.format = format ?? 'ics')
				}
				options={formats.map((option) => ({ ...option, disabled: busy }))}
			/>

			{#if exports.format !== 'backup'}
				<div class="calendars">
					{@render choices(university, m.calendars_university())}
					{@render choices(
						own,
						exports.format === 'ics' ? m.calendars_other() : m.calendars_export_calendars()
					)}
					{#if exports.format === 'share' && own.length === 0}
						<p class="note">{m.calendars_export_no_own()}</p>
					{/if}
				</div>
			{/if}

			{#if exports.format === 'ics' && exports.snapshot}
				<div class="group">
					<Select
						label={m.calendars_export_range()}
						options={ranges}
						value={exports.range}
						disabled={busy}
						onchange={(value: SnapshotRange) => (exports.range = value)}
					/>
					<ul class="notes">
						<li><IconInfo aria-hidden="true" />{m.calendars_export_snapshot_note()}</li>
						<li><IconInfo aria-hidden="true" />{m.calendars_export_google_hint()}</li>
					</ul>
				</div>
			{/if}

			{#if exports.format === 'ics' && exports.chosen.length > 1}
				<RadioGroup
					label={m.calendars_export_layout()}
					variant="cards"
					bind:value={
						() => (exports.single ? 'single' : 'separate'),
						(layout) => (exports.single = layout === 'single')
					}
					options={layouts.map((option) => ({ ...option, disabled: busy }))}
				/>
			{/if}

			{#if exports.personal}
				<p class="privacy"><IconLock aria-hidden="true" />{m.calendars_export_privacy()}</p>
			{/if}

			{#if exports.partial}
				<Banner
					tone="warning"
					title={m.calendars_export_partial_title()}
					message={missing}
					role="alert"
				/>
			{/if}
		</div>
	{/if}
	{#snippet footer()}
		{#if exports && exports.ready.length > 0}
			<Button variant="ghost" onclick={() => (manager.exporting = false)}>{m.ui_close()}</Button>
		{:else}
			<Button variant="ghost" disabled={busy} onclick={() => (manager.exporting = false)}>
				{m.ui_cancel()}
			</Button>
			{#if shareable}
				<Button
					variant="tonal"
					icon={IconShare}
					disabled={!exports?.canExport || busy}
					onclick={() => void run('share')}
				>
					{m.calendars_export_share()}
				</Button>
			{/if}
			<Button
				variant="solid"
				loading={busy}
				disabled={!exports?.canExport}
				onclick={() => void run('download')}
			>
				{exports?.partial ? m.calendars_export_anyway() : m.calendars_export()}
			</Button>
		{/if}
	{/snippet}
</Overlay>

<style>
	.export {
		display: grid;
		gap: 24px;
		padding-block-start: 4px;
	}

	.calendars,
	.group {
		display: grid;
		gap: 12px;
	}

	.notes {
		display: grid;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.notes li,
	.privacy {
		display: grid;
		grid-template-columns: 16px minmax(0, 1fr);
		gap: 8px;
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}

	.notes :global(svg),
	.privacy :global(svg) {
		inline-size: 16px;
		block-size: 16px;
		margin-block-start: 1px;
	}

	.note {
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
