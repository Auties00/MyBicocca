<script lang="ts">
	import type { MoodleAssignment, MoodleSubmissionStatus } from '@mybicocca/data-api/elearning';
	import TeacherHtml from '#lib/features/course/components/TeacherHtml.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { activityInstructions, briefFiles, isBlankHtml } from '../model.ts';
	import FileList from './FileList.svelte';

	interface Props {
		assignment: MoodleAssignment;
		status: MoodleSubmissionStatus | undefined;
		courseId: number;
	}

	let { assignment, status, courseId }: Props = $props();

	const intro = $derived(isBlankHtml(assignment.intro) ? null : (assignment.intro ?? null));
	const files = $derived(briefFiles(assignment, status));
	const instructions = $derived(activityInstructions(assignment, status));
</script>

<!-- What the teacher asks for, beside or over the student's work. -->
<div class="task">
	{#if intro}
		<TeacherHtml html={intro} size="sm" />
	{:else if files.length === 0 && instructions.html === null && instructions.files.length === 0}
		<p class="nothing">{m.assignment_no_brief()}</p>
	{/if}
	{#if files.length > 0}
		<FileList {files} {courseId} label={m.assignment_attachments()} />
	{/if}
	{#if instructions.html}
		<TeacherHtml html={instructions.html} size="sm" />
	{/if}
	{#if instructions.files.length > 0}
		<FileList files={instructions.files} {courseId} label={m.assignment_instructions()} />
	{/if}
</div>

<style>
	.task {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-4);
	}

	.nothing {
		color: var(--text-muted);
		font: var(--type-ui);
	}
</style>
