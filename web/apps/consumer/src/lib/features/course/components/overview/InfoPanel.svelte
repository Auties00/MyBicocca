<script lang="ts">
	import { formatDate } from '#lib/format/dates.ts';
	import { formatNumber } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { teachesIn, type CourseLevel, type Semester, type Syllabus } from '../../syllabus.ts';

	interface Props {
		syllabus: Syllabus;
	}

	let { syllabus }: Props = $props();

	const levelName: Record<CourseLevel, () => string> = {
		bachelor: m.course_level_bachelor,
		master: m.course_level_master,
		doctorate: m.course_level_doctorate
	};
	const semesterName: Record<Semester, () => string> = {
		first: m.course_semester_first,
		second: m.course_semester_second,
		annual: m.course_semester_annual
	};
	const semesterRange: Record<Semester, () => string> = {
		first: m.course_semester_first_range,
		second: m.course_semester_second_range,
		annual: m.course_semester_annual_range
	};

	/** September to August: the academic year. */
	const MONTHS = [8, 9, 10, 11, 0, 1, 2, 3, 4, 5, 6, 7];
	const monthNames = MONTHS.map((month) => ({
		month,
		initial: formatDate(new Date(2025, month, 1), 'monthYear')
			.charAt(0)
			.toLocaleUpperCase()
	}));

	const language = $derived(
		syllabus.language === null
			? null
			: syllabus.language.charAt(0).toLocaleUpperCase() + syllabus.language.slice(1).toLowerCase()
	);
</script>

<!-- What the syllabus says of the course, as rows of the app's lists: label on the left, value on the right. -->
<section class="info" aria-labelledby="course-info-title">
	<h2 class="heading" id="course-info-title">{m.course_info_title()}</h2>

	<dl class="facts">
		{#if syllabus.credits !== null}
			<div class="row">
				<dt>{m.course_credits_caption()}</dt>
				<dd>{formatNumber(syllabus.credits)} {m.course_credits_unit()}</dd>
			</div>
		{/if}
		{#if syllabus.hours !== null}
			<div class="row">
				<dt>{m.course_hours_caption()}</dt>
				<dd>{formatNumber(syllabus.hours)} {m.course_hours_unit()}</dd>
			</div>
		{/if}
		{#if language !== null}
			<div class="row">
				<dt>{m.course_language_caption()}</dt>
				<dd>{language}</dd>
			</div>
		{/if}
		{#if syllabus.level !== null}
			<div class="row">
				<dt>{m.course_level_caption()}</dt>
				<dd>{levelName[syllabus.level]()}</dd>
			</div>
		{/if}
		{#if syllabus.semester !== null}
			{@const term = syllabus.semester}
			<div class="row term">
				<dt>{semesterName[term]()}</dt>
				<dd>{semesterRange[term]()}</dd>
				<ol class="months" aria-hidden="true">
					{#each monthNames as { month, initial } (month)}
						<li class={{ on: teachesIn(term, month) }}>
							<span class="initial">{initial}</span>
							<span class="tick"></span>
						</li>
					{/each}
				</ol>
			</div>
		{/if}
	</dl>
</section>

<style>
	.info {
		display: grid;
		gap: 12px;
		min-inline-size: 0;
	}

	.heading {
		padding-inline: 4px;
		color: var(--text-muted);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.facts {
		display: grid;
		gap: 2px;
		margin: 0;
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 4px 16px;
		padding: 12px 16px;
		border-radius: var(--r-2xs);
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	.row:first-child {
		border-start-start-radius: var(--r-lg);
		border-start-end-radius: var(--r-lg);
	}

	.row:last-child {
		border-end-start-radius: var(--r-lg);
		border-end-end-radius: var(--r-lg);
	}

	dt {
		color: var(--text-muted);
		font: var(--type-ui);
	}

	dt::first-letter {
		text-transform: uppercase;
	}

	dd {
		margin: 0;
		font: var(--type-ui-strong);
		font-variant-numeric: tabular-nums;
		text-align: end;
	}

	.term .months {
		flex-basis: 100%;
	}

	/* The year from September: the months the course is taught in are lit. */
	.months {
		display: grid;
		grid-template-columns: repeat(12, minmax(0, 1fr));
		gap: 4px;
		margin: 6px 0 0;
		padding: 0;
		list-style: none;
	}

	.months li {
		display: grid;
		justify-items: center;
		gap: 4px;
		color: var(--text-subtle);
		font: var(--type-label);
	}

	.months li.on {
		color: var(--text);
	}

	.tick {
		inline-size: 100%;
		block-size: 4px;
		border-radius: var(--r-pill);
		background: var(--surface-sunken);
	}

	.on .tick {
		background: var(--course-bar);
	}
</style>
