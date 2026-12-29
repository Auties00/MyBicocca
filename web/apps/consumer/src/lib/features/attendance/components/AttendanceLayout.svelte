<script lang="ts">
	import type { Snippet } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconQrCode from '~icons/ph/qr-code';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { isOpenCareer } from '#lib/data/careers.ts';
	import CareerTabs from '#lib/features/careers/CareerTabs.svelte';
	import ClosedCareerBanner from '#lib/features/careers/ClosedCareerBanner.svelte';
	import { pageScope } from '#lib/features/careers/scope.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import Button from '#lib/ui/Button.svelte';
	import ListDetail from '#lib/ui/ListDetail.svelte';
	import Fab from '#lib/ui/Fab.svelte';
	import ReloadButton from '#lib/features/services/components/ReloadButton.svelte';
	import { pageKey } from '#lib/features/services/pageKey.svelte.ts';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader, { type HeaderSkeleton } from '#lib/ui/PageHeader.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import type { Href, Icon } from '#lib/ui/types.ts';
	import { checkInFlow } from '../checkInFlow.svelte.ts';
	import { courseHeading } from '../labels.ts';
	import { attendanceQuery } from '../queries.ts';
	import { setAttendanceShell } from '../shell.ts';
	import CheckInSheet from './CheckInSheet.svelte';
	import CourseList from './CourseList.svelte';
	import { expanded } from '#lib/ui/media.ts';

	interface Props {
		/** The open level: a course, or the check-in (also the default pane beside the list). */
		children: Snippet;
	}

	interface Header {
		title: string;
		eyebrow?: string;
		subtitle?: string;
		back?: { href: Href; label: string };
		/** `pending`: the course's own action, its place held until the course is known. */
		action?: { href: Href; label: string; icon: Icon; variant: 'solid' | 'tonal' } | 'pending';
		/** Bars for the lines not known yet. */
		loading?: boolean | HeaderSkeleton;
	}

	let { children }: Props = $props();

	const CHECK_IN = '/(app)/services/attendance/check-in';

	/* The courses beside a course or the check-in: where that needs it, the services column folds. */

	const scope = $derived(pageScope());
	/* Closed: the attendance stays to read; checking in is done from an open career. */
	const closed = $derived(scope !== undefined && !isOpenCareer(scope.career));
	const several = $derived((scope?.account.careers.length ?? 0) > 1);
	const courses = query(() => scope && attendanceQuery(scope));
	const flow = $derived(checkInFlow(session.current?.account.id));
	let twoPanes = $state<boolean>();
	const wide = $derived(twoPanes === true);

	setAttendanceShell({
		get wide() {
			return wide;
		},
		courses,
		get flow() {
			return flow;
		}
	});

	const slug = $derived(page.params.course);
	const course = $derived(
		slug === undefined ? undefined : courses.data?.find((item) => item.slug === slug)
	);
	const heading = $derived(course && courseHeading(course));
	const pending = $derived(courses.data === undefined && courses.status === 'pending');

	/* Where one level fits, the page shows the list or a course, and the check-in in a sheet over the list. */
	const level = $derived<'list' | 'course' | 'check-in'>(
		slug !== undefined ? 'course' : page.route.id === CHECK_IN ? 'check-in' : 'list'
	);

	const listHref = resolve('services/attendance');
	const checkInHref = resolve('services/attendance/check-in');
	const courseHref = (slug: string) => resolve(`services/attendance/${slug}`);
	const toList = { href: listHref, label: m.attendance_title() };

	const count = $derived(
		courses.data !== undefined && courses.data.length > 0
			? m.attendance_to_attend({ count: courses.data.length })
			: undefined
	);

	/*
	 * One header whatever the size, so the top bar's title and Back change in place rather than
	 * through a header leaving as another arrives. Beside the list it names the page and the pane
	 * names its level; alone, it names the level.
	 */
	const header = $derived.by((): Header => {
		if (wide || level !== 'course') {
			const checkInOpen = wide && level !== 'course';
			return {
				title: m.attendance_title(),
				subtitle: count,
				back: { href: shellHref('services'), label: m.shell_services() },
				action:
					checkInOpen || !expanded.current
						? undefined
						: {
								href: checkInHref,
								label: m.attendance_check_in(),
								icon: IconQrCode,
								variant: 'solid'
							},
				loading: pending && { eyebrow: false }
			};
		}
		return {
			title: heading?.title ?? (pending ? '' : m.attendance_course_label()),
			eyebrow: heading?.eyebrow,
			subtitle: heading?.teacher,
			back: toList,
			action: pending
				? 'pending'
				: course?.elearningId == null
					? undefined
					: {
							href: resolve(`elearning/${course.elearningId}`),
							label: m.attendance_open_elearning(),
							icon: IconGraduationCap,
							variant: 'tonal'
						},
			loading: pending
		};
	});

	const documentTitle = $derived(
		[
			slug !== undefined
				? (heading?.title ?? m.attendance_course_label())
				: level === 'check-in'
					? m.attendance_check_in()
					: undefined,
			m.attendance_title(),
			m.app_name()
		]
			.filter(Boolean)
			.join(' · ')
	);

	pageKey(
		() =>
			!closed &&
			level !== 'check-in' && {
				key: 'r',
				label: m.attendance_check_in(),
				run: () => goto(checkInHref, { reset: false })
			}
	);

	/* An outcome that has been seen is cleared on the way out, so coming back finds the form. */
	beforeNavigate((navigation) => {
		const ended = flow;
		if (
			ended?.phase.name === 'result' &&
			ended.noticed() &&
			navigation.to?.url.pathname !== page.url.pathname
		) {
			navigation.complete.then(
				() => ended.reset(),
				() => undefined
			);
		}
	});
</script>

<svelte:head>
	<title>{documentTitle}</title>
</svelte:head>

{#snippet headerAction()}
	{#if wide || level !== 'course'}
		<ReloadButton
			onrefresh={courses.refresh}
			refreshing={courses.refreshing}
			disabled={courses.data === undefined}
		/>
	{/if}
	{#if header.action === 'pending'}
		<Skeleton width="11.5rem" height="var(--control-h)" radius="var(--r-sm)" />
	{:else if header.action}
		<Button
			data-sveltekit-reset={header.action.href === checkInHref ? 'false' : undefined}
			variant={header.action.variant}
			icon={header.action.icon}
			href={header.action.href}
			unavailable={closed && header.action.href === checkInHref
				? m.common_career_closed_action()
				: undefined}
		>
			{header.action.label}
		</Button>
	{/if}
{/snippet}

{#snippet careers()}
	{#if scope}<CareerTabs career={scope.career} base={listHref} />{/if}
{/snippet}

{#snippet list()}
	<CourseList {courses} selected={wide ? slug : undefined} dense={wide} />
{/snippet}

<PullToRefresh onrefresh={courses.refresh} refreshing={courses.refreshing}>
	<Page width="dashboard">
		<PageHeader
			title={header.title}
			eyebrow={header.eyebrow}
			subtitle={header.subtitle}
			back={header.back}
			actions={header.action || wide || level !== 'course' ? headerAction : undefined}
			loading={header.loading}
			meta={several && (wide || level !== 'course') ? careers : undefined}
			pinMeta
		/>
		{#if closed && scope && (wide || level !== 'course')}
			<ClosedCareerBanner
				career={scope.career}
				message={m.common_career_closed_attendance()}
				base={listHref}
			/>
		{/if}
		<!-- Beside the list the check-in is the default pane: the index route shows it there. -->
		<ListDetail
			{list}
			detail={level === 'course' ? children : undefined}
			placeholder={children}
			listWidth={340}
			detailMin={424}
			bind:twoPanes
			listLabel={m.attendance_courses_label()}
			current={slug === undefined ? undefined : courseHref(slug)}
			items={courses.data?.map((item) => courseHref(item.slug))}
			closeHref={listHref}
		/>
		{#if level !== 'course' && !wide}
			<!-- The sheet comes over the list, which stays where it is. -->
			<div data-sveltekit-reset="false">
				<Fab
					icon={IconQrCode}
					label={m.attendance_check_in()}
					href={checkInHref}
					shortcut="R"
					unavailable={closed ? m.common_career_closed_action() : undefined}
				/>
			</div>
		{/if}
	</Page>
</PullToRefresh>

{#if flow && twoPanes === false}
	<CheckInSheet open={level === 'check-in'} {flow} />
{/if}
