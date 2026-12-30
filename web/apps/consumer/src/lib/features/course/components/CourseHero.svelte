<script lang="ts">
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconStar from '~icons/ph/star';
	import IconStarFill from '~icons/ph/star-fill';
	import { m } from '#lib/paraglide/messages.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import IconButton from '#lib/ui/IconButton.svelte';
	import { compact, expanded } from '#lib/ui/media.ts';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import type { CourseState } from '../course.svelte.ts';

	interface Props {
		course: CourseState;
	}

	let { course }: Props = $props();

	/* A course's page opens as any other page: its year and code, its name, who teaches it. */
	const eyebrow = $derived([course.period, course.code.code].filter(Boolean).join(' · '));
	const teacherPending = $derived(
		course.teacher === undefined &&
			((course.info.data === undefined && course.info.status === 'pending') ||
				(course.record.data === undefined && course.record.status === 'pending'))
	);

	let refreshing = $state(false);

	async function refresh() {
		refreshing = true;
		await course.refresh();
		refreshing = false;
	}
</script>

{#snippet actions()}
	<span class="tools" aria-busy={course.loading}>
		<!-- Below 1024 px a pull refreshes instead. -->
		{#if expanded.current}
			<IconButton
				icon={IconArrowClockwise}
				label={m.course_refresh()}
				variant="outline"
				loading={refreshing}
				onclick={refresh}
			/>
		{/if}
		<!-- A phone's bar holds the title, so the star would take a row of its own: the course's
		     card on the grid stars it there. -->
		{#if course.membership && !compact.current}
			<span class={['star', { on: course.favourite }]}>
				<IconButton
					icon={course.favourite ? IconStarFill : IconStar}
					label={course.favourite ? m.course_unfavourite() : m.course_favourite()}
					variant="outline"
					pressed={course.favourite}
					onclick={course.toggleFavourite}
				/>
			</span>
		{/if}
	</span>
{/snippet}

<PageHeader
	title={course.title ?? ''}
	eyebrow={eyebrow || undefined}
	eyebrowCode
	titleLang="it"
	subtitle={course.teacher ? m.course_teacher({ name: course.teacher }) : undefined}
	back={{ href: shellHref('elearning'), label: m.course_back() }}
	actions={expanded.current || (course.membership && !compact.current) ? actions : undefined}
	iconActions
	loading={course.title === undefined || teacherPending
		? { eyebrow: !eyebrow, title: 1, subtitle: teacherPending }
		: false}
/>

<style>
	.tools {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.star.on :global(svg) {
		color: var(--gold);
	}
</style>
