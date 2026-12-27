<script lang="ts">
	import type { Snippet } from 'svelte';
	import { onMount, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Role } from '@mybicocca/lab-server/protocol';
	import IconX from '~icons/ph/x';
	import { ApiError, buildingApi, me, type Me } from '#lib/lab/api.ts';
	import { Editor } from '#lib/lab/editor.svelte.ts';
	import { setLab, type Lab } from '#lib/lab/lab.ts';
	import { WalkableAreas } from '#lib/lab/plan.svelte.ts';
	import Status from '#lib/lab/Status.svelte';
	import { Venue } from '#lib/lab/venue.svelte.ts';
	import Button from '#lib/ui/Button.svelte';

	let { children }: { children: Snippet } = $props();

	let lab = $state.raw<Lab>();
	let problem = $state<string>();

	setLab(() => lab!);

	async function start() {
		problem = undefined;
		try {
			lab = open(await me());
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			problem =
				e.status === 401 || e.status === 403
					? `You're not allowed in here: ${e.message}.`
					: `The Lab didn't open: ${e.message}.`;
		}
	}

	function open(who: Me): Lab {
		const building = who.buildings[0];
		const api = buildingApi(building);
		const venue = new Venue(api);
		const readonly = who.role !== 'editor';
		const walkable = new WalkableAreas(venue, api, !readonly);
		// Everything is new while loading; only what changes after that needs working out again.
		venue.onchange = (changes) => {
			if (venue.link !== 'loading') walkable.changed(changes);
		};
		venue.open();
		return { building, me: who, readonly, api, venue, editor: new Editor(), walkable };
	}

	function close() {
		lab?.venue.close();
		lab?.walkable.close();
	}

	onMount(() => {
		void start();
		return close;
	});

	/** An editor changed what this person may do. */
	function reopen(before: Lab, role: Role) {
		const unsent = before.venue.waiting;
		close();
		lab = open({ ...before.me, role });
		lab.venue.notice =
			role === 'editor'
				? 'You can edit now.'
				: `You can only look now.${unsent > 0 ? ' Your last changes were not saved.' : ''}`;
	}

	$effect(() => {
		const role = lab?.venue.role;
		if (lab && role && role !== lab.me.role) untrack(() => reopen(lab!, role));
	});

	$effect(() => {
		if (!lab || lab.venue.link === 'loading') return;
		const { walkable, venue } = lab;
		const grids = venue.grids;
		untrack(() => walkable.adopt(grids));
	});

	const PAGES = [
		['/lab', 'Map'],
		['/lab/recordings', 'Recordings'],
		['/lab/phones', 'Phones'],
		['/lab/people', 'People']
	] as const;
</script>

<svelte:head><title>{lab ? `${lab.building} · Lab` : 'Lab'}</title></svelte:head>

<svelte:window
	onbeforeunload={(event) => {
		if (lab && lab.venue.waiting > 0) event.preventDefault();
	}}
/>

<div class="lab" data-page-fill="viewport">
	<header>
		<h1>{lab?.building ?? 'Lab'}</h1>
		<nav aria-label="Lab">
			{#each PAGES as [path, name] (path)}
				<a
					href={resolve(path)}
					aria-current={page.url.pathname === resolve(path) ? 'page' : undefined}
				>
					{name}
				</a>
			{/each}
		</nav>
		{#if lab}<Status {lab} />{/if}
	</header>

	{#if lab}
		{@render children()}
		{#if lab.venue.notice}
			<div class="notice" role="status">
				{lab.venue.notice}
				<Button
					variant="quiet"
					icon={IconX}
					label="Dismiss"
					onclick={() => (lab!.venue.notice = undefined)}
				/>
			</div>
		{/if}
	{:else if problem}
		<div class="problem">
			<p>{problem}</p>
			<Button variant="primary" onclick={start}>Try again</Button>
		</div>
	{/if}
</div>

<style>
	.lab {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		block-size: 100dvh;
	}

	header {
		display: flex;
		align-items: center;
		gap: 20px;
		min-block-size: 48px;
		padding-inline: 16px;
		border-block-end: 1px solid var(--hairline);
		background: var(--surface);
	}

	header > :global(.status) {
		margin-inline-start: auto;
	}

	h1 {
		font: var(--type-title-s);
	}

	nav {
		display: flex;
		align-self: stretch;
	}

	nav a {
		position: relative;
		display: grid;
		align-items: center;
		padding-inline: 10px;
		color: var(--text-muted);
		font: var(--type-ui);
		text-decoration: none;
	}

	nav a:hover,
	nav a[aria-current] {
		color: var(--text);
	}

	nav a[aria-current]::after {
		content: '';
		position: absolute;
		inset: auto 10px -1px;
		block-size: 2px;
		border-radius: 1px;
		background: var(--accent);
	}

	.notice {
		position: fixed;
		inset-block-end: 68px;
		inset-inline: 16px;
		z-index: var(--z-band);
		display: flex;
		align-items: center;
		gap: 12px;
		inline-size: fit-content;
		max-inline-size: 60ch;
		margin-inline: auto;
		padding: 8px 8px 8px 16px;
		border-radius: var(--r-sm);
		background: var(--surface-raised);
		box-shadow: var(--elev-overlay);
		font: var(--type-ui);
	}

	.problem {
		display: grid;
		justify-items: center;
		align-content: center;
		gap: 16px;
		padding: 24px;
	}

	@media (max-width: 800px) {
		header {
			gap: 8px;
			padding-inline: 12px;
		}

		header :global(.people) {
			display: none;
		}
	}

	@media (max-width: 480px) {
		header {
			flex-wrap: wrap;
			row-gap: 0;
		}

		h1,
		header > :global(.status) {
			padding-block-start: 10px;
		}

		nav {
			order: 1;
			flex-basis: 100%;
			block-size: 40px;
			margin-inline: -10px;
		}
	}
</style>
