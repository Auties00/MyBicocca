<script lang="ts">
	import IconWarning from '~icons/ph/warning';
	import { academicYearLabel } from '#lib/data/academicYear.ts';
	import { FolderImport } from '#lib/features/calendars/importing.svelte.ts';
	import { programmeTitle } from '#lib/features/calendars/labels.ts';
	import type { FolderCourse } from '#lib/features/calendars/link.ts';
	import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import { courseYearLabel } from '#lib/features/courseSelection/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Badge from '#lib/ui/Badge.svelte';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { colorKeySwatch } from '#lib/features/calendars/colors.ts';
	import type { CalendarEvent } from '../model.ts';
	import { weekdayShort } from '../format.ts';
	import ColorPicker from './ColorPicker.svelte';

	interface Props {
		manager: CalendarsManager;
		/** The folder link's fragment; null closes the pane. */
		importing: FolderImport | null;
		/** What the calendar shows, for the courses already there and the lessons that clash. */
		shown: readonly CalendarEvent[];
		onclose: () => void;
	}

	let { manager, importing, shown, onclose }: Props = $props();

	let open = $derived(importing !== null);

	const folder = $derived(importing?.folder ?? null);
	/* A course whose lessons the calendar already shows comes in all the same, said beside it. */
	const present = $derived(
		new Set(
			shown.flatMap((event) =>
				event.source === 'lesson' && event.activityCode ? [event.activityCode] : []
			)
		)
	);
	const clashes = $derived(importing && importing.week ? importing.clashes(shown) : 0);

	function split(course: FolderCourse): string {
		return [course.stream, course.exerciseGroup, course.labGroup]
			.filter((part): part is string => part !== null)
			.join(' · ');
	}

	function line(course: FolderCourse): string {
		const days = [
			...new Set(
				(importing?.lessonsOf(course.adCod) ?? []).map((lesson) => weekdayShort(lesson.date))
			)
		];
		return [
			course.courseYear > 0 ? courseYearLabel(course.courseYear) : null,
			split(course) || null,
			days.length > 0 ? days.join(', ') : null
		]
			.filter((part) => part !== null)
			.join(' · ');
	}

	const errorText = $derived(
		importing?.error === 'newer_version'
			? m.calendars_import_newer()
			: importing?.error === 'empty'
				? m.calendars_import_empty()
				: m.calendars_import_malformed()
	);

	async function add() {
		const store = manager.store;
		if (!importing || !store) return;
		if (await importing.add(store)) {
			toast.success(m.calendars_import_added({ name: importing.name }));
			onclose();
		} else {
			toast.error(m.calendars_failed());
		}
	}
</script>

<Overlay
	bind:open={() => open, (value) => !value && onclose()}
	title={m.calendars_import_title()}
	subtitle={folder ? m.calendars_import_from_link() : undefined}
	wide="side"
	dismissible={!importing?.adding}
>
	{#if importing?.error}
		<EmptyState
			title={m.calendars_import_cannot()}
			body={errorText}
			icon={IconWarning}
			tone="neutral"
		/>
	{:else if !folder}
		<p class="loading" role="status"><Spinner size={16} />{m.common_loading()}</p>
	{:else if importing}
		<div class="pane">
			<div class="card">
				<span
					class="calendar-swatch chip"
					aria-hidden="true"
					style:--sw-h={importing.colorKey ? colorKeySwatch(importing.colorKey).hue : undefined}
					style:--sw-c={importing.colorKey ? colorKeySwatch(importing.colorKey).chroma : undefined}
				></span>
				<div class="what">
					<strong class="name">{importing.name || folder.name}</strong>
					<span class="sub">
						{importing.programName ? programmeTitle(importing.programName) : folder.programCode}
						· {academicYearLabel(folder.academicYear)}
					</span>
				</div>
				<div class="tags">
					<Badge tone="accent">{m.calendars_share_lessons_row()}</Badge>
					{#if folder.include.exams}<Badge tone="accent">{m.calendars_exam_dates()}</Badge>{/if}
				</div>
			</div>

			{#if clashes > 0}
				<Banner tone="info" message={m.calendars_import_clashes({ count: clashes })} />
			{/if}

			<ListGroup
				title={m.calendars_import_courses({ count: folder.courses.length })}
				size="sm"
				level={3}
			>
				{#each folder.courses as course (course.adCod)}
					{#snippet already()}
						<span class="present">{m.calendars_import_present()}</span>
					{/snippet}
					<ListRow
						title={course.name}
						titleLang="it"
						description={line(course) || undefined}
						trailing={present.has(course.adCod) ? already : undefined}
						lines={1}
					/>
				{/each}
			</ListGroup>

			<div class="naming">
				<TextField label={m.calendars_editor_name()} bind:value={importing.name} maxlength={80} />
				<ColorPicker
					label={m.calendars_editor_color()}
					value={importing.colorKey}
					none={{ label: m.calendars_color_course(), swatch: null }}
					onchange={(key) => importing && (importing.colorKey = key)}
				/>
			</div>
			<p class="note">{m.calendars_import_note()}</p>
		</div>
	{/if}
	{#snippet footer()}
		<Button variant="ghost" disabled={importing?.adding} onclick={onclose}>{m.ui_cancel()}</Button>
		{#if folder}
			<Button variant="solid" loading={importing?.adding} onclick={() => void add()}>
				{m.calendars_import_add()}
			</Button>
		{/if}
	{/snippet}
</Overlay>

<style>
	.pane {
		display: grid;
		gap: var(--sp-5);
	}

	.card {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 4px 12px;
		padding: 14px;
		border: 1px solid var(--hairline);
		border-radius: var(--r-md);
		background: var(--surface);
	}

	.chip {
		inline-size: 22px;
		block-size: 22px;
		border-radius: 7px;
		background: var(--sw-accent, var(--accent));
	}

	.what {
		display: grid;
		min-inline-size: 0;
	}

	.name {
		overflow: hidden;
		font: var(--type-ui-strong);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sub {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		grid-column: 2;
	}

	.present {
		color: var(--text-muted);
		font: var(--type-label);
		white-space: nowrap;
	}

	.naming {
		display: grid;
		gap: var(--sp-4);
	}

	.note {
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}

	.loading {
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
