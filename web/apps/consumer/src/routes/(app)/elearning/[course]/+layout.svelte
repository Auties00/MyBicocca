<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { session } from '#lib/data/session.svelte.ts';
	import CourseLayout from '#lib/features/course/components/CourseLayout.svelte';
	import CourseListPane from '#lib/features/elearning/components/CourseListPane.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import ListDetail from '#lib/ui/ListDetail.svelte';
	import type { LayoutData } from './$types';

	interface Props {
		data: LayoutData;
		children: Snippet;
	}

	let { data, children }: Props = $props();

	/* As Services' column: the pane and the least a course's page keeps beside it. */
	const PANE_WIDTH = 288;
	const COURSE_MIN = 800;
	let twoPanes = $state<boolean>();

	/*
	 * The pane stands beside the course's tabs only: a file, a video, a quiz or a discussion
	 * opened from them takes the whole area, as a document does.
	 */
	const TABS = new Set(['', '/content', '/quizzes', '/assignments', '/forums']);
	const tab = $derived(TABS.has((page.route.id ?? '').replace('/(app)/elearning/[course]', '')));
</script>

{#snippet course()}
	<!-- The tabs (overview, content, quizzes/, assignments/, forums/) render only their panel: the
	     layout owns the page, the header and the tab bar. Activity pages render on their own. -->
	<CourseLayout courseId={data.courseId} besidePane={tab && twoPanes === true}>
		{@render children()}
	</CourseLayout>
{/snippet}

<!--
	Where the area is wide enough the student's courses stay in a pane on the left, as Services'
	do, and the open course takes the rest; otherwise the course is a page of its own.
-->
<div class="elearning">
	{#if !tab}
		{@render course()}
	{:else}
		<ListDetail
			navigation
			listWidth={PANE_WIDTH}
			detailMin={COURSE_MIN}
			listLabel={m.elearning_title()}
			bind:twoPanes
			detail={course}
		>
			{#snippet list()}
				<!-- Mounted only beside a course, so a phone never loads what the pane shows. -->
				{#if twoPanes}
					{#key session.current?.account.id}
						<CourseListPane current={data.courseId} />
					{/key}
				{/if}
			{/snippet}
		</ListDetail>
	{/if}
</div>

<style>
	/* Stands in for the shell's main column, which pages lay themselves out in. */
	.elearning {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-inline-size: 0;
	}
</style>
