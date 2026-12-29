<script lang="ts">
	import IconCaretRight from '~icons/ph/caret-right';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import { untrack } from 'svelte';
	import { academicYear, academicYearLabel } from '#lib/data/academicYear.ts';
	import { leadScope } from '#lib/data/careerInView.svelte.ts';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { programmeTitle } from '#lib/features/calendars/labels.ts';
	import { calendarName, type CalendarCourse } from '#lib/features/calendars/link.ts';
	import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import {
		degreeYears,
		programmesQuery,
		type Programme
	} from '#lib/features/calendars/programmes.ts';
	import CourseSelection from '#lib/features/courseSelection/components/CourseSelection.svelte';
	import { CourseSelectionController } from '#lib/features/courseSelection/controller.svelte.ts';
	import { courseName, courseYearLabel } from '#lib/features/courseSelection/labels.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import SearchField from '#lib/ui/SearchField.svelte';
	import Select from '#lib/ui/Select.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import Switch from '#lib/ui/Switch.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';

	interface Props {
		manager: CalendarsManager;
	}

	let { manager }: Props = $props();

	/** At most this many programmes are listed at once; the search narrows them. */
	const SHOWN = 60;

	type Step = 'programme' | 'details' | 'courses';
	let step = $state<Step>('programme');
	const current = academicYear();
	let year = $state(current);
	let search = $state('');
	let programme = $state.raw<Programme | null>(null);
	let courseYear = $state(1);
	let lessons = $state(true);
	let exams = $state(true);
	let name = $state('');
	let nameTried = $state(false);
	let saving = $state(false);
	let discarding = $state(false);

	const controller = new CourseSelectionController();

	const programmes = query(() => {
		const scope = session.current;
		return scope && manager.creating && programmesQuery(scope, year);
	});

	const found = $derived.by(() => {
		const words = search.trim().toLocaleLowerCase('it-IT').split(/\s+/).filter(Boolean);
		return (programmes.data ?? []).filter((item) => {
			const text = `${item.name} ${item.code}`.toLocaleLowerCase('it-IT');
			return words.every((word) => text.includes(word));
		});
	});

	/* Every time the flow opens it starts over. */
	$effect(() => {
		if (!manager.creating) return;
		untrack(() => {
			step = 'programme';
			year = current;
			search = '';
			programme = null;
			lessons = true;
			exams = true;
			nameTried = false;
		});
	});

	const years = [current, current - 1].map((value) => ({
		value: String(value),
		label: academicYearLabel(value)
	}));
	const courseYears = $derived(
		Array.from({ length: degreeYears(programme?.courseType ?? null) }, (_, index) => ({
			value: String(index + 1),
			label: courseYearLabel(index + 1)
		}))
	);
	const nameProblem = $derived(
		calendarName(name) === '' ? m.calendars_editor_name_required() : null
	);

	function pick(item: Programme) {
		programme = item;
		courseYear = 1;
		name = `${programmeTitle(item.name)} · ${courseYearLabel(1)}`;
		step = 'details';
	}

	function setCourseYear(value: number) {
		const previous = programme
			? `${programmeTitle(programme.name)} · ${courseYearLabel(courseYear)}`
			: '';
		courseYear = value;
		if (programme && (name === previous || name.trim() === '')) {
			name = `${programmeTitle(programme.name)} · ${courseYearLabel(value)}`;
		}
	}

	function toCourses(event: SubmitEvent) {
		event.preventDefault();
		nameTried = true;
		const scope = leadScope();
		if (nameProblem !== null || !programme || !scope || (!lessons && !exams)) return;
		step = 'courses';
		void controller.loadProgramme(scope, programme, year, courseYear);
	}

	const chosen = $derived(controller.selection);
	const dirty = $derived(step !== 'programme');

	async function create() {
		const store = manager.store;
		if (!store || !programme || chosen.length === 0 || saving) return;
		saving = true;
		const names = new Map(controller.courses.map((course) => [course.code, course.name]));
		const courses: CalendarCourse[] = chosen.map((saved) => ({
			adCod: saved.adCod,
			name: courseName(names.get(saved.adCod) ?? saved.adCod),
			offerYear: year,
			courseYear,
			programCode: null,
			stream: saved.stream ?? null,
			exerciseGroup: saved.exerciseGroup ?? null,
			labGroup: saved.labGroup ?? null,
			unitIds: []
		}));
		try {
			await store.createCalendar(
				'programme',
				{
					name,
					academicYear: year,
					programCode: programme.code,
					include: { lessons, exams },
					courses
				},
				{ programName: programme.name }
			);
			toast.success(m.calendars_programme_created());
			manager.creating = false;
		} catch {
			toast.error(m.calendars_failed(), { afterLock: 'same-account' });
		} finally {
			saving = false;
		}
	}

	function back() {
		step = step === 'courses' ? 'details' : 'programme';
	}

	const subtitle = $derived(
		step === 'programme'
			? m.calendars_new_step_programme()
			: step === 'details'
				? m.calendars_new_step_details()
				: m.calendars_new_step_courses()
	);
</script>

<Overlay
	bind:open={manager.creating}
	title={programme && step !== 'programme'
		? programmeTitle(programme.name)
		: m.calendars_follow_programme()}
	{subtitle}
	size="lg"
	onback={step === 'programme' ? undefined : back}
	dismissible={!saving}
	onbeforeclose={() => {
		if (!dirty) return true;
		discarding = true;
		return false;
	}}
>
	{#if manager.creating}
		{#if step === 'programme'}
			<div class="step">
				<p class="note">{m.calendars_new_intro()}</p>
				<div class="filters">
					<Select
						label={m.calendars_new_year()}
						options={years}
						value={String(year)}
						onchange={(value) => (year = Number(value))}
					/>
					<SearchField
						label={m.calendars_new_search()}
						placeholder={m.calendars_new_search_placeholder()}
						bind:value={search}
					/>
				</div>
				{#if programmes.error && !programmes.data}
					<ErrorState
						message={m.calendars_new_programmes_failed()}
						onretry={programmes.refresh}
						retrying={programmes.refreshing}
					/>
				{:else if !programmes.data}
					<div class="placeholder" role="status" aria-busy="true">
						{#each { length: 5 }, row (row)}
							<Skeleton variant="text" width={`${70 - row * 7}%`} />
						{/each}
					</div>
				{:else}
					<ListGroup
						label={m.calendars_new_programmes()}
						size="sm"
						description={found.length > SHOWN
							? m.calendars_new_more({ count: found.length - SHOWN })
							: undefined}
					>
						{#each found.slice(0, SHOWN) as item (item.code)}
							{#snippet go()}
								<IconCaretRight aria-hidden="true" />
							{/snippet}
							<ListRow
								title={programmeTitle(item.name)}
								description={`${item.code}${item.courseType ? ` · ${item.courseType}` : ''}`}
								icon={IconGraduationCap}
								trailing={go}
								lines={1}
								onclick={() => pick(item)}
							/>
						{:else}
							<ListRow title={m.calendars_new_no_programmes()} muted />
						{/each}
					</ListGroup>
				{/if}
			</div>
		{:else if step === 'details'}
			{#snippet lessonsSwitch()}
				<Switch bind:checked={lessons} />
			{/snippet}
			{#snippet examsSwitch()}
				<Switch bind:checked={exams} />
			{/snippet}
			<form id="follow-programme-details" class="step" onsubmit={toCourses}>
				<Select
					label={m.calendars_new_course_year()}
					options={courseYears}
					value={String(courseYear)}
					onchange={(value) => setCourseYear(Number(value))}
				/>
				<ListGroup title={m.calendars_new_include()} size="sm" level={3}>
					<ListRow
						title={m.calendars_share_lessons_row()}
						description={m.calendars_share_lessons_description()}
						control={lessonsSwitch}
					/>
					<ListRow
						title={m.calendars_exam_dates()}
						description={m.calendars_new_exams_description()}
						control={examsSwitch}
					/>
				</ListGroup>
				{#if !lessons && !exams}
					<p class="problem" role="alert">{m.calendars_new_include_none()}</p>
				{/if}
				<TextField
					label={m.calendars_editor_name()}
					bind:value={name}
					maxlength={80}
					error={nameTried ? (nameProblem ?? undefined) : undefined}
				/>
			</form>
		{:else}
			<div class="step">
				<CourseSelection
					{controller}
					level={3}
					onretry={() => {
						const scope = leadScope();
						if (scope && programme)
							void controller.loadProgramme(scope, programme, year, courseYear);
					}}
				/>
			</div>
		{/if}
	{/if}
	{#snippet footer()}
		{#if step === 'details'}
			<Button variant="ghost" onclick={back}>{m.ui_back()}</Button>
			<Button variant="solid" type="submit" form="follow-programme-details">
				{m.calendars_share_next()}
			</Button>
		{:else if step === 'courses'}
			<p class="note grow">{m.calendars_new_chosen({ count: chosen.length })}</p>
			<Button
				variant="solid"
				loading={saving}
				disabled={chosen.length === 0}
				onclick={() => void create()}
			>
				{m.calendars_new_create()}
			</Button>
		{/if}
	{/snippet}
</Overlay>

<ConfirmDialog
	bind:open={discarding}
	title={m.calendars_discard_title()}
	message={m.calendars_discard_body()}
	confirmLabel={m.calendars_discard_confirm()}
	cancelLabel={m.calendars_discard_keep()}
	tone="danger"
	onconfirm={() => {
		manager.creating = false;
	}}
/>

<style>
	.step {
		display: grid;
		gap: var(--sp-5);
	}

	.filters {
		display: grid;
		grid-template-columns: minmax(120px, 160px) minmax(0, 1fr);
		align-items: end;
		gap: var(--sp-3);
	}

	.note {
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}

	.grow {
		flex: 1;
	}

	.problem {
		color: var(--danger-text, var(--text-muted));
		font: var(--type-meta);
	}

	.placeholder {
		display: grid;
		gap: 14px;
		padding: 8px 4px;
	}

	/* In a zoomed page the search has 30 px beside the menu. */
	@media (width < 320px) {
		.filters {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
