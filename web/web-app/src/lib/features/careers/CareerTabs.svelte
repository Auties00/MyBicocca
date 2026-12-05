<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import type { ResolvedPathname } from '$app/types';
	import { navigating, page } from '$app/state';
	import { CAREER_PARAM, careerInView } from '#lib/data/careerInView.svelte.ts';
	import {
		careerFromParam,
		careerParam,
		careerShortLabels,
		isOpenCareer,
		orderedCareers
	} from '#lib/data/careers.ts';
	import type { Career } from '#lib/data/account.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Tabs from '#lib/ui/Tabs.svelte';

	interface Props {
		/** The career shown. */
		career: Career;
		/**
		 * The page the tabs link to, with each career's `?carriera=`: the root of the section,
		 * so switching leaves any page open inside it. Without it the tabs are buttons.
		 */
		base?: string;
		/** Things to do in each career, on the tabs of the others (an outcome to decide, say). */
		counts?: ReadonlyMap<number, number>;
		/** Button tabs: the student picked another career. */
		onselect?: (career: Career) => void;
	}

	let { career, base, counts, onselect }: Props = $props();

	const careers = $derived(orderedCareers(session.current?.account.careers ?? []));
	const labels = $derived(careerShortLabels(careers));
	const items = $derived(
		careers.map((item) => {
			const count = item.id === career.id ? undefined : counts?.get(item.id);
			return {
				value: String(item.id),
				label: labels.get(item.id) ?? '',
				detail: isOpenCareer(item) ? m.common_career_open() : m.common_career_closed(),
				href:
					base === undefined
						? undefined
						: (`${base}?${CAREER_PARAM}=${careerParam(item, careers)}` as ResolvedPathname),
				count: count ? count : undefined
			};
		})
	);

	/*
	 * The career in view changed elsewhere (in the Profile, over this page): an address that names
	 * another career is brought in line once the Profile is closed, since moving the page under
	 * it would close it.
	 */
	$effect(() => {
		const account = session.active;
		const inView = account && careerInView.of(account);
		const overlaid = (page.state as { profile?: unknown }).profile !== undefined;
		const named = careerFromParam(page.url.searchParams.get(CAREER_PARAM), careers);
		if (base === undefined || inView === undefined || overlaid || named === undefined) return;
		/* Only on its own page, and not while a link is being followed: its address decides. */
		if (navigating.to !== null || page.url.pathname !== base) return;
		if (named.id === inView.id) return;
		untrack(() => {
			// eslint-disable-next-line svelte/no-navigation-without-resolve -- `base` is a resolved path
			void goto(`${base}?${CAREER_PARAM}=${careerParam(inView, careers)}`, {
				replace: true,
				reset: false
			});
		});
	});
</script>

{#if careers.length > 1}
	<div class="careers">
		<Tabs
			{items}
			value={String(career.id)}
			label={m.common_careers_label()}
			onchange={(value) => {
				const picked = careers.find((item) => String(item.id) === value);
				if (picked) onselect?.(picked);
			}}
		/>
	</div>
{/if}

<style>
	.careers {
		min-inline-size: 0;
		inline-size: 100%;
	}
</style>
