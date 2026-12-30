<script lang="ts">
	import IconCheck from '~icons/ph/check';
	import IconDownloadSimple from '~icons/ph/download-simple';
	import IconInfo from '~icons/ph/info';
	import {
		snapshotDates,
		type ExportFile,
		type SnapshotRange
	} from '#lib/features/calendars/exporter.ts';
	import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import { entrySwatch } from '#lib/features/calendars/tree.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import RadioGroup from '#lib/ui/RadioGroup.svelte';
	import Select from '#lib/ui/Select.svelte';
	import { clock } from '../clock.svelte.ts';
	import { dayMonth, monthYearInline } from '../format.ts';
	import CalendarCheck from './CalendarCheck.svelte';

	interface Props {
		manager: CalendarsManager;
	}

	let { manager }: Props = $props();

	const exports = $derived(manager.exports);
	const busy = $derived(exports?.preparing === true);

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

	function save(file: ExportFile) {
		if (exports?.save(file)) manager.pageDone();
	}
</script>

{#snippet choices(list: NonNullable<typeof exports>['choices'])}
	{#if exports && list.length > 0}
		<ListGroup label={m.calendars_export_calendars()} size="sm" level={3}>
			{#each list as choice (choice.entry.id)}
				{#snippet check()}
					<CalendarCheck
						swatch={entrySwatch(choice.entry)}
						checked={exports.selected.includes(choice.entry.id)}
						disabled={busy}
						onchange={(on) => exports.toggle(choice.entry.id, on)}
					/>
				{/snippet}
				<ListRow title={choice.name} control={check} controlStart />
			{/each}
		</ListGroup>
	{/if}
{/snippet}

{#if exports && exports.ready.length > 0}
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
{:else if exports}
	<div class="export">
		<div class="calendars">
			{@render choices(exports.choices)}
		</div>

		{#if exports.chosen.length > 0}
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

		{#if exports.chosen.length > 1}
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

	.notes li {
		display: grid;
		grid-template-columns: calc(16px * var(--icon-scale)) minmax(0, 1fr);
		gap: 8px;
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}

	.notes :global(svg) {
		inline-size: 16px;
		block-size: 16px;
		margin-block-start: 1px;
	}

	.note {
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
