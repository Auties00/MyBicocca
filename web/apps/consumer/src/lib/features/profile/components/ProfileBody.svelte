<script lang="ts">
	import { resolve } from '$app/paths';
	import { viewScope } from '#lib/data/careerInView.svelte.ts';
	import { provideScope } from '#lib/features/careers/scope.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { setCourseFrame } from '../courseFrame.ts';
	import { profileRoute } from '../profileView.ts';
	import CourseDetail from './CourseDetail.svelte';
	import LibrettoList from './LibrettoList.svelte';
	import ProfileHome from './ProfileHome.svelte';
	import SimulatorPage from './SimulatorPage.svelte';

	interface Props {
		/** The address of the page of the Profile to show. */
		url: URL;
		/**
		 * In the pane over the page (from 600 px): a course is docked in it, its actions inline.
		 * Otherwise the Profile is a page, and a course a page of its own with Back to the libretto.
		 */
		docked: boolean;
	}

	let { url, docked }: Props = $props();

	/* The Profile shows the career in view, whatever the address of the page under it. */
	const scope = $derived(viewScope());
	provideScope(() => scope);
	setCourseFrame({
		get docked() {
			return docked;
		},
		get inline() {
			return docked;
		},
		back: { href: resolve('profile/exams'), label: m.profile_libretto_title() }
	});

	const route = $derived(profileRoute(url));
</script>

{#if scope}
	<div class="profile">
		{#key scope.career.id}
			{#if route.name === 'home'}
				<ProfileHome />
			{:else if route.name === 'libretto'}
				<LibrettoList {url} />
			{:else if route.name === 'course'}
				<CourseDetail id={route.id} />
			{:else}
				<SimulatorPage {url} />
			{/if}
		{/key}
	</div>
{/if}

<style>
	.profile {
		display: grid;
		gap: var(--sp-5);
	}

	/* On paper blocks: from the second sheet of a grid on Firefox prints no icon (ListDetail). */
	@media print {
		@supports (-moz-appearance: none) {
			.profile {
				display: block;
			}

			.profile > :global(* + *) {
				margin-block-start: var(--sp-5);
			}
		}
	}
</style>
