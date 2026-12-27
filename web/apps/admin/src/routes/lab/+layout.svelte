<script lang="ts">
	import type { Snippet } from 'svelte';
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Actor } from '@mybicocca/lab-server/protocol';
	import IconX from '~icons/ph/x-bold';
	import '#lib/ui/theme.css';
	import { account, ApiError, buildingApi, me, type Me } from '#lib/lab/api.ts';
	import { Editor } from '#lib/lab/editor.svelte.ts';
	import Here from '#lib/lab/Here.svelte';
	import { setLab, type Lab } from '#lib/lab/lab.ts';
	import { WalkableAreas } from '#lib/lab/plan.svelte.ts';
	import ProfileCard from '#lib/lab/ProfileCard.svelte';
	import Status from '#lib/lab/Status.svelte';
	import { Venue } from '#lib/lab/venue.svelte.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Tooltip from '#lib/ui/Tooltip.svelte';

	let { children }: { children: Snippet } = $props();

	let lab = $state.raw<Lab>();
	let problem = $state<string>();
	/** Whose profile is open. */
	let seen = $state<string | null>(null);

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

	function open(who: Me, building = who.buildings[0]): Lab {
		const api = buildingApi(building);
		const venue = new Venue(api);
		const readonly = who.role !== 'editor';
		const walkable = new WalkableAreas(venue, api, !readonly);
		// Everything is new while loading; only what changes after that needs working out again.
		venue.onchange = (changes) => {
			if (venue.link !== 'loading') walkable.changed(changes);
		};
		venue.open();
		const editor = new Editor();
		return {
			building,
			choose,
			me: who,
			readonly,
			api,
			account,
			venue,
			editor,
			walkable,
			showProfile: (who) => (seen = who)
		};
	}

	function choose(building: string) {
		if (!lab || building === lab.building) return;
		if (lab.venue.waiting > 0) {
			lab.venue.notice = 'Your last changes are still being saved. Try again in a moment.';
			return;
		}
		close();
		lab = open(lab.me, building);
	}

	function close() {
		lab?.venue.close();
		lab?.walkable.close();
	}

	onMount(() => {
		void start();
		return close;
	});

	/** An editor changed what this person may do, or linked their login to someone or unlinked it. */
	function follow(before: Lab, { id, role }: Pick<Actor, 'id' | 'role'>) {
		const who = { ...before.me, id, role };
		if (role === before.me.role) {
			lab = { ...before, me: who };
			// The names don't know of an unlinked login yet.
			lab.venue.notice =
				id === who.name
					? `${id} is a person of its own again.`
					: `You are ${lab.venue.nameOf(id)} here now.`;
			return;
		}
		const unsent = before.venue.waiting;
		close();
		lab = open(who, before.building);
		lab.venue.notice =
			role === 'editor'
				? 'You can edit now.'
				: `You can only look now.${unsent > 0 ? ' Your last changes were not saved.' : ''}`;
	}

	$effect(() => {
		const you = lab?.venue.you;
		if (lab && you && (you.role !== lab.me.role || you.id !== lab.me.id))
			untrack(() => follow(lab!, you));
	});

	$effect(() => {
		if (!lab || lab.venue.link === 'loading') return;
		const { walkable, venue } = lab;
		const grids = venue.grids;
		untrack(() => walkable.adopt(grids));
	});

	let width = $state(0);

	const PAGES = [
		['/lab', 'Map'],
		['/lab/recordings', 'Recordings'],
		['/lab/phones', 'Phones'],
		['/lab/people', 'People']
	] as const;
</script>

<svelte:head><title>{lab ? `${lab.building} · MyBicocca Lab` : 'MyBicocca Lab'}</title></svelte:head
>

<svelte:window
	onbeforeunload={(event) => {
		if (lab && lab.venue.waiting > 0) event.preventDefault();
	}}
/>

<div class="lab lab-theme" data-page-fill="viewport">
	<header bind:clientWidth={width}>
		<h1><Brand /></h1>
		<nav aria-label="Lab">
			{#each PAGES as [path, name] (path)}
				<a
					href={resolve(path)}
					aria-current={page.url.pathname === resolve(path) ? 'page' : undefined}
				>
					<span>{name}</span>
				</a>
			{/each}
		</nav>
		{#if lab}
			<div class="now">
				<Here
					{lab}
					most={width < 480 ? 3 : width < 800 ? 4 : 6}
					onphones={() => void goto(resolve('/lab/phones'))}
				/>
				<Status {lab} />
			</div>
		{/if}
	</header>

	{#if lab}
		{@render children()}
		<ProfileCard {lab} bind:who={seen} onmap={() => void goto(resolve('/lab'))} />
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
	<Tooltip />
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
		gap: 4px 20px;
		min-block-size: 55px;
		padding-inline: 20px 18px;
		border-block-end: 1px solid var(--border);
		background: var(--surface);
	}

	h1 {
		display: grid;
	}

	nav {
		display: flex;
		gap: 2px;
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
	}

	/* Centred by its capitals, like the words of the logo. */
	nav span {
		text-box: trim-both cap alphabetic;
	}

	nav a:hover {
		background: var(--surface-hover);
		color: var(--text);
	}

	nav a[aria-current] {
		background: var(--container);
		color: var(--on-container);
	}

	.now {
		display: flex;
		align-items: center;
		gap: 16px;
		margin-inline-start: auto;
	}

	.notice {
		position: fixed;
		inset-block-end: 76px;
		inset-inline: 16px;
		z-index: var(--z-band);
		display: flex;
		align-items: center;
		gap: 12px;
		inline-size: fit-content;
		max-inline-size: 60ch;
		margin-inline: auto;
		padding: 8px 8px 8px 18px;
		border-radius: var(--r-md);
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

	@media (max-width: 640px) {
		header {
			flex-wrap: wrap;
			padding: 4px 8px 6px 16px;
		}

		.now {
			gap: 8px;
			padding-inline-end: 6px;
		}

		nav {
			order: 1;
			flex-basis: 100%;
			justify-content: space-between;
			margin-inline-start: -8px;
		}

		nav a {
			min-block-size: 44px;
		}
	}
</style>
