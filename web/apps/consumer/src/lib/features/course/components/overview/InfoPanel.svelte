<script lang="ts">
	import { formatNumber } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { Semester, Syllabus } from '../../syllabus.ts';

	interface Props {
		syllabus: Syllabus;
	}

	let { syllabus }: Props = $props();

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

	const facts = $derived.by(() => {
		const { credits, hours, language, semester } = syllabus;
		return [
			credits !== null && {
				label: m.course_credits_caption(),
				value: `${formatNumber(credits)} ${m.course_credits_unit()}`
			},
			hours !== null && {
				label: m.course_hours_caption(),
				value: `${formatNumber(hours)} ${m.course_hours_unit()}`
			},
			language !== null && {
				label: m.course_language_caption(),
				value: language.charAt(0).toLocaleUpperCase() + language.slice(1).toLowerCase()
			},
			semester !== null && { label: semesterName[semester](), value: semesterRange[semester]() }
		].filter((fact) => fact !== false);
	});
</script>

<!-- What a student asks of a course first, in one card: two to a row, or all in one where it is wide. -->
<div class="wrap">
	<dl class="facts" style:--count={facts.length}>
		{#each facts as { label, value } (label)}
			<div class="fact">
				<dt>{label}</dt>
				<dd>{value}</dd>
			</div>
		{/each}
	</dl>
</div>

<style>
	.wrap {
		container-type: inline-size;
	}

	/* The cells' lines lie to their right and under them; those at the card's edge are cut off. */
	.facts {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		margin: 0;
		overflow: hidden;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--inner-light);
	}

	.fact {
		display: grid;
		align-content: start;
		gap: 2px;
		padding: 12px 16px;
		box-shadow:
			1px 0 0 var(--hairline),
			0 1px 0 var(--hairline);
	}

	.fact:last-child:nth-child(odd) {
		grid-column: 1 / -1;
	}

	@container (width >= 560px) {
		.facts {
			grid-template-columns: repeat(var(--count), minmax(0, 1fr));
		}

		.fact:last-child:nth-child(odd) {
			grid-column: auto;
		}
	}

	/* With large text on a small phone "Secondo semestre" has no room in half a card. */
	@container (width < 17rem) {
		.facts {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	dt {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	dd {
		margin: 0;
		font: var(--type-ui-strong);
		font-variant-numeric: tabular-nums;
	}
</style>
