<script lang="ts">
	import { beforeNavigate } from '$app/navigation';
	import { session } from '#lib/data/session.svelte.ts';
	import { linkableCourses } from '#lib/features/calendars/courseLinks.ts';
	import {
		COUNT_MAX,
		LOCATION_MAX,
		NOTES_MAX,
		TITLE_MAX,
		type RepeatEnd,
		type RepeatPreset
	} from '#lib/features/calendars/editor.ts';
	import type { EventActions } from '#lib/features/calendars/events.svelte.ts';
	import type { CourseLink } from '#lib/features/calendars/model.ts';
	import { weekdays, type Weekday } from '#lib/features/calendars/recurrence.ts';
	import { addDays, isIsoDate, startOfWeek, weekdayIndex } from '#lib/format/days.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import FilterChip from '#lib/ui/FilterChip.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import RadioGroup from '#lib/ui/RadioGroup.svelte';
	import Select from '#lib/ui/Select.svelte';
	import Switch from '#lib/ui/Switch.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import Textarea from '#lib/ui/Textarea.svelte';
	import { displayTitle, weekdayDayMonth, weekdayShort } from '../format.ts';

	interface Props {
		actions: EventActions;
	}

	let { actions }: Props = $props();

	const formId = $props.id();

	const editing = $derived(actions.editing);
	const target = $derived(editing?.target);
	/* One occurrence edited on its own stays in its series' calendar and cannot repeat. */
	const single = $derived(target?.kind === 'occurrence');
	const problems = $derived(editing?.tried ? editing.problems : {});

	const title = $derived(
		target?.kind === 'new' ? m.calendars_event_new() : m.calendars_event_edit()
	);
	const subtitle = $derived(
		editing && single
			? m.calendars_event_only_on({ date: weekdayDayMonth(editing.initial.startDate) })
			: undefined
	);

	const calendarOptions = $derived(
		actions.calendars.length > 0
			? actions.calendars.map((calendar) => ({ value: calendar.id, label: calendar.name }))
			: [{ value: '', label: m.calendars_event_personal_new() }]
	);

	const repeatOptions = $derived([
		{ value: 'none' as const, label: m.calendars_repeat_none() },
		{ value: 'daily' as const, label: m.calendars_repeat_daily() },
		{ value: 'weekly' as const, label: m.calendars_repeat_weekly() },
		{ value: 'biweekly' as const, label: m.calendars_repeat_biweekly() },
		{ value: 'monthly' as const, label: m.calendars_repeat_monthly() },
		{ value: 'yearly' as const, label: m.calendars_repeat_yearly() },
		/* A rule an import brought, offered only while the event has it. */
		...(editing?.form.custom
			? [{ value: 'custom' as const, label: m.calendars_repeat_custom() }]
			: [])
	]);

	const endOptions = [
		{ value: 'never' as const, label: m.calendars_repeat_end_never() },
		{ value: 'until' as const, label: m.calendars_repeat_end_until() },
		{ value: 'count' as const, label: m.calendars_repeat_end_count() }
	];

	/* Labelled by a week's days in the user's language, Monday first. */
	const weekdayLabels = $derived.by(() => {
		const monday = startOfWeek(editing?.form.startDate || '2026-01-05');
		return weekdays.map((day, index) => ({ day, label: weekdayShort(addDays(monday, index)) }));
	});

	/* The courses the calendar shows lessons of; a link to another course stays listed. */
	let courses = $state.raw<CourseLink[]>([]);
	$effect(() => {
		const scope = session.current;
		if (!actions.open || !scope) return;
		let live = true;
		linkableCourses(scope)
			.then((list) => {
				if (live) courses = list;
			})
			.catch(() => undefined);
		return () => {
			live = false;
		};
	});

	const courseOptions = $derived.by(() => {
		const linked = editing?.form.course;
		const list =
			linked && !courses.some((course) => course.activityCode === linked.activityCode)
				? [linked, ...courses]
				: courses;
		return [
			{ value: '', label: m.calendars_event_no_course() },
			...list.map((course) => ({
				value: course.activityCode,
				label: displayTitle({ title: course.name })
			}))
		];
	});

	function chooseCourse(code: string) {
		if (!editing) return;
		const linked = editing.form.course;
		editing.form.course =
			code === ''
				? null
				: linked?.activityCode === code
					? linked
					: (courses.find((course) => course.activityCode === code) ?? null);
	}

	const startWeekday = $derived(
		editing && isIsoDate(editing.form.startDate)
			? weekdays[weekdayIndex(editing.form.startDate)]
			: null
	);

	function toggleDay(day: Weekday, on: boolean) {
		if (!editing) return;
		const others = editing.form.weekdays.filter((existing) => existing !== day);
		editing.form.weekdays = on ? weekdays.filter((d) => d === day || others.includes(d)) : others;
	}

	/* A day missing or a time missing: said under the field that lacks it. */
	const startDay = $derived(editing ? isIsoDate(editing.form.startDate) : true);
	const endDay = $derived(editing ? isIsoDate(editing.form.endDate) : true);
	const endError = $derived(
		problems.end === 'before-start'
			? m.calendars_event_end_before_start()
			: problems.end && !endDay
				? m.calendars_event_pick_date()
				: undefined
	);

	/** The dialog asking whether to drop the editor's changes. */
	let discarding = $state(false);

	/** Whether it may close now; changes ask first. */
	function mayClose(): boolean {
		if (editing?.saving) return false;
		if (!editing?.dirty) return true;
		discarding = true;
		return false;
	}

	/* Back and typed addresses ask too; closing the tab gets the browser's own prompt. */
	beforeNavigate((navigation) => {
		if (!actions.open || !editing?.dirty) return;
		navigation.cancel();
		if (navigation.type !== 'leave') discarding = true;
	});

	const question = $derived(actions.question);
	const deleting = $derived(question?.action === 'delete');
</script>

<Overlay
	bind:open={actions.open}
	{title}
	{subtitle}
	dismissible={!editing?.saving}
	onbeforeclose={mayClose}
>
	{#if actions.open && editing}
		{@const form = editing.form}
		<form
			id={formId}
			class="editor"
			novalidate
			onsubmit={(event) => {
				event.preventDefault();
				void actions.save();
			}}
		>
			<TextField
				label={m.calendars_event_title()}
				bind:value={editing.form.title}
				error={problems.title === 'required'
					? m.calendars_event_title_required()
					: problems.title
						? m.calendars_editor_name_too_long({ max: TITLE_MAX })
						: undefined}
				maxlength={TITLE_MAX}
				autocomplete="off"
				data-autofocus={target?.kind === 'new' || undefined}
			/>
			{#if !single}
				<Select
					label={m.calendars_event_calendar()}
					options={calendarOptions}
					value={form.calendarId}
					onchange={(value) => (editing.form.calendarId = value)}
				/>
			{/if}

			<div class="group">
				<Switch label={m.calendars_event_all_day()} bind:checked={editing.form.allDay} />
				<div class={['when', { timed: !form.allDay }]}>
					<TextField
						type="date"
						label={m.calendars_event_start_date()}
						value={form.startDate}
						oninput={(event) => editing.setStart(event.currentTarget.value, form.startTime)}
						error={problems.start && !startDay ? m.calendars_event_pick_date() : undefined}
						required
					/>
					{#if !form.allDay}
						<TextField
							type="time"
							label={m.calendars_event_start_time()}
							value={form.startTime}
							oninput={(event) => editing.setStart(form.startDate, event.currentTarget.value)}
							error={problems.start && startDay ? m.calendars_event_pick_time() : undefined}
							required
						/>
					{/if}
					<TextField
						type="date"
						label={m.calendars_event_end_date()}
						bind:value={editing.form.endDate}
						min={form.startDate}
						error={endError}
						required
					/>
					{#if !form.allDay}
						<TextField
							type="time"
							label={m.calendars_event_end_time()}
							bind:value={editing.form.endTime}
							error={problems.end && endDay && problems.end !== 'before-start'
								? m.calendars_event_pick_time()
								: undefined}
							invalid={problems.end === 'before-start'}
							required
						/>
					{/if}
				</div>
			</div>

			{#if !single}
				<div class="group">
					<Select
						label={m.calendars_event_repeat()}
						options={repeatOptions}
						value={form.repeat}
						onchange={(value: RepeatPreset) => (editing.form.repeat = value)}
					/>
					{#if form.repeat === 'weekly' || form.repeat === 'biweekly'}
						<div class="days" role="group" aria-label={m.calendars_event_weekdays()}>
							<!-- The start's weekday stays on: the first occurrence has to follow the rule. -->
							{#each weekdayLabels as { day, label } (day)}
								{@const starts = startWeekday === day}
								<FilterChip
									{label}
									selected={starts || form.weekdays.includes(day)}
									disabled={starts}
									onchange={(on) => toggleDay(day, on)}
								/>
							{/each}
						</div>
					{/if}
					{#if form.repeat !== 'none'}
						<div class="ends">
							<Select
								label={m.calendars_event_repeat_end()}
								options={endOptions}
								value={form.ends}
								onchange={(value: RepeatEnd) => (editing.form.ends = value)}
							/>
							{#if form.ends === 'until'}
								<TextField
									type="date"
									label={m.calendars_event_until()}
									bind:value={editing.form.until}
									min={form.startDate}
									error={problems.until === 'before-start'
										? m.calendars_event_until_before_start()
										: problems.until
											? m.calendars_event_pick_date()
											: undefined}
									required
								/>
							{:else if form.ends === 'count'}
								<TextField
									type="number"
									inputmode="numeric"
									min="1"
									max={COUNT_MAX}
									label={m.calendars_event_count()}
									bind:value={editing.form.count}
									error={problems.count
										? m.calendars_event_count_invalid({ max: COUNT_MAX })
										: undefined}
									required
								/>
							{/if}
						</div>
					{/if}
				</div>
			{/if}

			<Select
				label={m.calendars_event_course()}
				options={courseOptions}
				value={form.course?.activityCode ?? ''}
				description={m.calendars_event_course_hint()}
				optional
				onchange={chooseCourse}
			/>
			<TextField
				label={m.calendars_event_location()}
				bind:value={editing.form.location}
				maxlength={LOCATION_MAX}
				autocomplete="off"
				optional
			/>
			<Textarea
				label={m.calendars_event_notes()}
				bind:value={editing.form.notes}
				maxlength={NOTES_MAX}
				rows={3}
				optional
			/>
		</form>
	{/if}
	{#snippet footer()}
		<Button
			variant="ghost"
			disabled={editing?.saving}
			onclick={() => {
				if (mayClose()) actions.open = false;
			}}
		>
			{m.ui_cancel()}
		</Button>
		<Button
			variant="solid"
			type="submit"
			form={formId}
			loading={editing?.saving}
			disabled={editing?.idle}
		>
			{m.calendars_save()}
		</Button>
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
		actions.open = false;
	}}
/>

<!-- A repeating event: only this occurrence, or the whole series? -->
<ConfirmDialog
	bind:open={
		() => actions.asking && question?.recurring === true, (open) => (actions.asking = open)
	}
	title={deleting && question
		? m.calendars_event_delete_title({ title: displayTitle(question.event) })
		: m.calendars_scope_edit_title()}
	message={deleting ? m.calendars_event_delete_body_recurring() : m.calendars_scope_edit_body()}
	confirmLabel={deleting ? m.calendars_event_delete_confirm() : m.calendars_scope_continue()}
	tone={deleting ? 'danger' : 'default'}
	onconfirm={actions.answer}
	errorMessage={() => (deleting ? m.calendars_event_delete_failed() : m.calendars_failed())}
>
	{#if question}
		<RadioGroup
			label={m.calendars_scope_label()}
			hideLabel
			variant="cards"
			bind:value={actions.scope}
			options={[
				{
					value: 'only',
					label: m.calendars_scope_only(),
					description: m.calendars_scope_only_description({
						date: weekdayDayMonth(question.event.firstDate)
					})
				},
				{
					value: 'all',
					label: m.calendars_scope_all(),
					description: m.calendars_scope_all_description()
				}
			]}
		/>
	{/if}
</ConfirmDialog>

<ConfirmDialog
	bind:open={
		() => actions.asking && question?.recurring === false, (open) => (actions.asking = open)
	}
	title={question ? m.calendars_event_delete_title({ title: displayTitle(question.event) }) : ''}
	message={m.calendars_event_delete_body()}
	confirmLabel={m.calendars_event_delete_confirm()}
	tone="danger"
	onconfirm={actions.answer}
	errorMessage={() => m.calendars_event_delete_failed()}
/>

<style>
	.editor {
		display: grid;
		gap: 24px;
		padding-block-start: 4px;
	}

	.group {
		display: grid;
		gap: 12px;
	}

	.when,
	.ends {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
		align-items: start;
	}

	/* A week on one row: on a phone the chips drop their check, the fill still marks the day. */
	.days {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 6px;
		container-type: inline-size;
	}

	.days :global(.chip) {
		justify-content: center;
		padding-inline: 4px;
	}

	@container (width < 30rem) {
		.days :global(.check) {
			display: none;
		}
	}
</style>
