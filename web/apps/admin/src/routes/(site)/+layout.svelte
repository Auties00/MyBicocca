<script lang="ts">
	import type { Snippet } from 'svelte';
	import { onMount, untrack } from 'svelte';
	import { snapshot } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import '#lib/ui/theme.css';
	import { ACTIVITY_AREAS } from '#lib/activity/deeds.ts';
	import { ApiError } from '#lib/api.ts';
	import Account from '#lib/people/Account.svelte';
	import { LiveSite, setSite } from '#lib/people/site.svelte.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Tooltip from '#lib/ui/Tooltip.svelte';

	let { children }: { children: Snippet } = $props();

	let site = $state.raw<LiveSite>();
	let problem = $state<string>();

	setSite(() => site!);

	async function start() {
		problem = undefined;
		try {
			site = await LiveSite.open();
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			problem = `This page didn't open: ${e.message}.`;
		}
	}

	onMount(() => void start());

	/** It scrolls instead of the window, for which SvelteKit would do the same. */
	let main = $state<HTMLElement>();
	let wanted = 0;
	$effect.pre(() => {
		void page.url.pathname;
		untrack(() => scroll(0));
	});
	function scroll(top: number) {
		wanted = top;
		main?.scrollTo({ top, behavior: 'instant' });
	}
	$effect(() => main?.scrollTo({ top: wanted, behavior: 'instant' }));
	snapshot({ capture: () => main?.scrollTop ?? 0, restore: scroll });

	$effect(() => site?.follow());

	/** Each with the areas that open it, any of them. */
	const PAGES = [
		['/(site)', 'Home', null],
		['/lab', 'Labs', ['map']],
		['/(site)/app', 'App', ['insights', 'announcements']],
		['/(site)/support', 'Support', ['support']],
		['/(site)/pulls', 'Pull requests', ['pulls']],
		['/(site)/people', 'People', ['people']],
		['/(site)/permissions', 'Permissions', ['people']],
		['/(site)/activity', 'Activity', ACTIVITY_AREAS]
	] as const;
	const pages = $derived(
		PAGES.filter(([, , areas]) => !areas || areas.some((area) => site?.may(area, 'view')))
	);
	/** Pages behind a page of the menu. */
	const BEHIND: Record<string, string> = {
		'/(site)/app/services': 'University services',
		'/(site)/app/crashes': 'Crashes',
		'/(site)/app/installs': 'Installs',
		'/(site)/app/actions': 'What people do',
		'/(site)/app/announcements': 'Announcements'
	};
	const title = $derived(
		PAGES.find(([route]) => page.route.id === route)?.[1] ?? BEHIND[page.route.id ?? '']
	);
</script>

<svelte:head>
	<title>{title && title !== 'Home' ? `${title} · ` : ''}MyBicocca Admin</title>
</svelte:head>

<div class="site lab-theme" data-page-fill="viewport">
	<header data-top-bar>
		<a class="brand" href={resolve('/(site)')}><Brand /></a>
		<nav aria-label="Pages">
			{#each pages as [route, name] (route)}
				{@const current = page.route.id === route}
				{@const behind = route !== '/(site)' && page.route.id?.startsWith(`${route}/`)}
				<a
					href={resolve(route)}
					aria-current={current ? 'page' : behind ? 'true' : undefined}
					{@attach (link) => {
						if (current || behind) link.scrollIntoView({ block: 'nearest', inline: 'center' });
					}}
				>
					{name}
				</a>
			{/each}
		</nav>
		{#if site}<div class="account"><Account {site} /></div>{/if}
	</header>
	{#if site}
		<main bind:this={main}>{@render children()}</main>
		{#if site.stale}<p class="stale" role="status">This may be out of date: {site.stale}.</p>{/if}
	{:else if problem}
		<div class="problem">
			<p>{problem}</p>
			<Button variant="primary" onclick={start}>Try again</Button>
		</div>
	{/if}
	<Tooltip />
</div>

<style>
	.site {
		display: grid;
		grid-template: auto minmax(0, 1fr) / minmax(0, 1fr);
		block-size: 100dvh;
	}

	header {
		/* Around every entry of the menu: beside it, above and below. */
		--room: 9px;
		display: flex;
		align-items: center;
		gap: 4px 20px;
		min-block-size: 55px;
		padding-inline: 20px 14px;
		border-block-end: 1px solid var(--border);
		background: var(--surface);
	}

	.brand {
		display: grid;
		border-radius: 8px;
	}

	nav {
		display: flex;
		gap: var(--room);
		min-inline-size: 0;
	}

	nav a {
		display: grid;
		align-items: center;
		min-block-size: 36px;
		padding-inline: 13px;
		border-radius: 12px;
		color: var(--text-muted);
		font: var(--type-ui-strong);
		text-decoration: none;
		white-space: nowrap;
	}

	nav a:hover {
		background: var(--surface-hover);
		color: var(--text);
	}

	nav a[aria-current] {
		background: var(--container);
		color: var(--on-container);
	}

	.account {
		margin-inline-start: auto;
	}

	main {
		overflow-y: auto;
		padding: 28px 24px 48px;
	}

	.stale {
		position: fixed;
		inset-block-end: 20px;
		inset-inline: 16px;
		z-index: var(--z-band);
		inline-size: fit-content;
		margin-inline: auto;
		padding: 12px 18px;
		border-radius: var(--r-md);
		background: var(--surface-raised);
		box-shadow: var(--elev-overlay);
	}

	.problem {
		display: grid;
		justify-items: center;
		align-content: center;
		gap: 16px;
		padding: 24px;
	}

	/* As many pages as there can be don't fit beside the brand. */
	@media (max-width: 1160px) {
		header {
			--room: 8px;
			flex-wrap: wrap;
			row-gap: var(--room);
			padding: 6px 8px var(--room) 16px;
		}

		nav {
			order: 1;
			flex-basis: 100%;
			margin-inline-start: -8px;
			overflow-x: auto;
			scrollbar-width: none;
		}

		nav a {
			padding-inline: 11px;
		}
	}

	@media (max-width: 760px) {
		nav a {
			min-block-size: 44px;
		}

		main {
			padding: 20px 16px 40px;
		}
	}
</style>
