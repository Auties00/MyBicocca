<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Career } from '#lib/data/account.ts';
	import { CAREER_PARAM, careerInView, viewScope } from '#lib/data/careerInView.svelte.ts';
	import { careerParam } from '#lib/data/careers.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import CareerTabs from '#lib/features/careers/CareerTabs.svelte';
	import { provideScope } from '#lib/features/careers/scope.svelte.ts';
	import { careerTitle } from '#lib/format/names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { expanded } from '#lib/ui/media.ts';
	import Overlay from '#lib/ui/Overlay.svelte';
	import { setCourseFrame } from '../courseFrame.ts';
	import { profilePane } from '../pane.svelte.ts';
	import CourseDetail from './CourseDetail.svelte';
	import LibrettoList from './LibrettoList.svelte';
	import ProfileHome from './ProfileHome.svelte';
	import SimulatorPage from './SimulatorPage.svelte';

	/* The pane shows the career in view, whatever the address of the page under it. */
	const scope = $derived(viewScope());
	const several = $derived((scope?.account.careers.length ?? 0) > 1);
	provideScope(() => scope);
	setCourseFrame({
		docked: true,
		inline: true,
		back: { href: resolve('profile/exams'), label: m.profile_libretto_title() }
	});

	const root = resolve('profile');
	const url = $derived(profilePane.url);
	const path = $derived(url.pathname.slice(root.length).replace(/^\/|\/$/g, ''));
	const page = $derived.by(() => {
		const course = /^exams\/(\d+)$/.exec(path);
		if (course) return { name: 'course' as const, id: Number(course[1]) };
		if (path === 'exams') return { name: 'libretto' as const };
		if (path === 'simulator') return { name: 'simulator' as const };
		return { name: 'home' as const };
	});

	const title = $derived.by(() => {
		switch (page.name) {
			case 'home':
				return m.profile_title();
			case 'libretto':
				return m.profile_libretto_title();
			case 'course':
				return m.profile_course_label();
			case 'simulator':
				return m.profile_simulator_title();
		}
	});
	const subtitle = $derived.by(() => {
		if (!scope) return undefined;
		const programme = careerTitle(scope.career);
		switch (scope.career.level) {
			case 'bachelor':
				return m.profile_subtitle_bachelor({ programme });
			case 'master':
				return m.profile_subtitle_master({ programme });
			default:
				return programme;
		}
	});

	/* Another career in the pane is another career in view: Servizi follows. */
	function pick(career: Career) {
		const account = session.active;
		if (!account) return;
		careerInView.set(account.id, career.id);
		const next = new URL(url);
		next.searchParams.set(CAREER_PARAM, careerParam(career, account.careers));
		profilePane.show(next);
	}
</script>

{#snippet careerHeader()}
	{#if scope}
		<CareerTabs career={scope.career} onselect={pick} />
	{/if}
{/snippet}

<Overlay
	open={profilePane.open}
	{title}
	{subtitle}
	subheader={profilePane.open && scope && page.name === 'home' && several
		? careerHeader
		: undefined}
	wide="side"
	size={expanded.current ? 'lg' : 'md'}
	onback={profilePane.inner ? () => profilePane.back() : undefined}
	onclose={() => profilePane.close()}
>
	{#if profilePane.open && scope}
		<div class="pane">
			{#key scope.career.id}
				{#if page.name === 'home'}
					<ProfileHome />
				{:else if page.name === 'libretto'}
					<LibrettoList {url} />
				{:else if page.name === 'course'}
					<CourseDetail id={page.id} />
				{:else}
					<SimulatorPage {url} />
				{/if}
			{/key}
		</div>
	{/if}
</Overlay>

<style>
	.pane {
		display: grid;
		gap: var(--sp-5);
	}
</style>
