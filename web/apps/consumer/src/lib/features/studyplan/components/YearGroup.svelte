<script lang="ts">
	import { italianTitleCase } from '#lib/format/names.ts';
	import { gradeText, rowGrade } from '#lib/features/profile/format.ts';
	import type { LibrettoRow } from '#lib/features/profile/transcript.ts';
	import YearSection from '#lib/features/profile/components/YearSection.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Badge from '#lib/ui/Badge.svelte';
	import Grade from '#lib/ui/Grade.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import { yearFacts, yearTitle } from '../labels.ts';
	import type { PlanYear } from '../plan.ts';
	import CreditChip from './CreditChip.svelte';
	import { studyPlanExamHref } from '../links.ts';

	interface Props {
		group: PlanYear;
		/** The record-book row of an activity, when the record book has loaded. */
		recordOf: (code: string | null) => LibrettoRow | undefined;
		/** Whether the record book has loaded: only then can credits be counted as earned. */
		known: boolean;
		/** `adsceId` of the open course. */
		selected?: number;
		/** The open course stands beside the list. */
		beside?: boolean;
		/** In one column the year opens and closes. */
		folds?: boolean;
		open?: boolean;
	}

	let {
		group,
		recordOf,
		known,
		selected,
		beside = false,
		folds = false,
		open = $bindable(true)
	}: Props = $props();

	const complete = $derived(known && group.earned >= group.credits && group.credits > 0);
</script>

{#snippet done()}<Badge tone="success">{m.studyplan_year_complete()}</Badge>{/snippet}

<YearSection
	title={yearTitle(group.year)}
	facts={yearFacts(group, known)}
	badge={complete ? done : undefined}
	{folds}
	bind:open
>
	{#each group.courses as course (course.id)}
		{@const record = recordOf(course.code)}
		{#snippet grade()}
			{#if record}
				<span class="grade">
					<Grade
						grade={rowGrade(record.grade, true)}
						spoken={record.grade
							? m.studyplan_activity_passed({ grade: gradeText(record.grade, true) })
							: undefined}
					/>
				</span>
			{/if}
		{/snippet}
		<ListRow
			title={italianTitleCase(course.name)}
			description={[
				...(course.code ? [course.code] : []),
				...(record?.state === 'attended' ? [m.studyplan_activity_attended()] : [])
			]}
			href={record ? studyPlanExamHref(record.id) : undefined}
			trailing={record?.state === 'passed' ? grade : undefined}
			selected={record !== undefined && record.id === selected}
			chevron={!beside}
		>
			{#snippet leading()}<CreditChip credits={course.credits} />{/snippet}
		</ListRow>
	{/each}
</YearSection>

<style>
	.grade {
		min-inline-size: 2.5ch;
		text-align: end;
	}

	/* Enlarged, it stands under the name, on the same edge. */
	:global(html[data-large-text]) .grade {
		text-align: start;
	}
</style>
