<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
	import { CAREER_PARAM } from '#lib/data/careerInView.svelte.ts';
	import type { Career } from '#lib/data/account.ts';
	import { careerParam, careerShortLabels, openCareers } from '#lib/data/careers.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';

	interface Props {
		/** The closed career on screen. */
		career: Career;
		/** What stays and what doesn't, in this page's words. */
		message: string;
		/** The page to open on the open career; without it, `onswitch` is called instead. */
		base?: string;
		onswitch?: (career: Career) => void;
	}

	let { career, message, base, onswitch }: Props = $props();

	const careers = $derived(session.current?.account.careers ?? []);
	const labels = $derived(careerShortLabels(careers));
	/* The newest open career, where the student can act. */
	const open = $derived(openCareers(careers)[0]);
	const openName = $derived(open && labels.get(open.id));
</script>

<Banner
	tone="info"
	title={m.common_career_closed_title({ name: labels.get(career.id) ?? '' })}
	{message}
>
	{#snippet actions()}
		{#if open && openName}
			{#if base !== undefined}
				<Button
					size="sm"
					href={`${base}?${CAREER_PARAM}=${careerParam(open, careers)}` as ResolvedPathname}
				>
					{m.common_career_switch({ name: openName })}
				</Button>
			{:else}
				<Button size="sm" onclick={() => onswitch?.(open)}>
					{m.common_career_switch({ name: openName })}
				</Button>
			{/if}
		{/if}
	{/snippet}
</Banner>
