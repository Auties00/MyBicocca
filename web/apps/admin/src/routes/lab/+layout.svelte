<script lang="ts">
	import type { Snippet } from 'svelte';
	import { onMount, untrack } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Actor, Me } from '@mybicocca/lab-server/protocol';
	import { may } from '@mybicocca/lab-server/rights';
	import IconHome from '~icons/material-symbols/home-outline';
	import IconX from '~icons/material-symbols/close';
	import '#lib/ui/theme.css';
	import { account, ApiError, buildingApi, me } from '#lib/api.ts';
	import { Editor } from '#lib/lab/editor.svelte.ts';
	import Here from '#lib/lab/Here.svelte';
	import { setLab, type Lab } from '#lib/lab/lab.ts';
	import { WalkableAreas } from '#lib/lab/plan.svelte.ts';
	import ProfileCard from '#lib/lab/ProfileCard.svelte';
	import Status from '#lib/lab/Status.svelte';
	import { Venue } from '#lib/lab/venue.svelte.ts';
	import Brand from '#lib/ui/Brand.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import Tooltip from '#lib/ui/Tooltip.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';

	let { children }: { children: Snippet } = $props();

	let lab = $state.raw<Lab>();
	let problem = $state<string>();
	/** Whose profile is open. */
	let seen = $state<string | null>(null);

	const NO_ACCESS = "Your tags don't let you see the Lab. Ask someone who manages people here";

	setLab(() => lab!);

	async function start() {
		problem = undefined;
		try {
			const who = await me();
			if (may(who.rights, 'map', 'view')) lab = open(who);
			else problem = `${NO_ACCESS}.`;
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
		const readonly = !may(who.rights, 'map', 'edit');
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
			may: (area, level) => may(who.rights, area, level),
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

	/** Said when the Lab closes or stops taking changes; the server may have refused some already. */
	const lossIn = ({ waiting, refused }: Lab['venue']) =>
		waiting > 0 || refused ? ' Your last changes were not saved.' : '';

	/** Someone changed what this person may do, or linked their login to someone or unlinked it. */
	function follow(before: Lab, { id, rights }: Pick<Actor, 'id' | 'rights'>) {
		const who = { ...before.me, id, rights };
		if (!may(rights, 'map', 'view')) return shut(before);
		if (may(rights, 'map', 'edit') === before.readonly) {
			close();
			lab = open(who, before.building);
			lab.venue.notice = before.readonly
				? 'You can edit now.'
				: `You can only look now.${lossIn(before.venue)}`;
			return;
		}
		lab = { ...before, me: who, may: (area, level) => may(rights, area, level) };
		if (id === before.me.id) return;
		// The names don't know of an unlinked login yet.
		lab.venue.notice =
			id === who.name
				? `${id} is a person of its own again.`
				: `You are ${lab.venue.nameOf(id)} here now.`;
	}

	function shut(before: Lab): void {
		close();
		lab = undefined;
		problem = `${NO_ACCESS}.${lossIn(before.venue)}`;
	}

	$effect(() => {
		const you = lab?.venue.you;
		if (!lab || !you) return;
		if (you.id !== lab.me.id || JSON.stringify(you.rights) !== JSON.stringify(lab.me.rights))
			untrack(() => follow(lab!, you));
	});

	$effect(() => {
		if (lab?.venue.link === 'barred') untrack(() => shut(lab!));
	});

	$effect(() => {
		if (!lab || lab.venue.link === 'loading') return;
		const { walkable, venue } = lab;
		const grids = venue.grids;
		untrack(() => walkable.adopt(grids));
	});

	let width = $state(0);

	const PAGES = [
		['/lab', 'Map', 'map'],
		['/lab/recordings', 'Recordings', 'recordings'],
		['/lab/phones', 'Phones', 'phones']
	] as const;

	const pages = $derived(PAGES.filter(([, , area]) => (lab ? lab.may(area, 'view') : !problem)));

	/** Where the person wants to go although some changes haven't been saved. */
	let leaving = $state.raw<string | null>(null);
	let sure = false;

	beforeNavigate(({ to, willUnload, cancel }) => {
		// The browser asks by itself before it leaves the site.
		if (willUnload || sure || !lab?.venue.waiting || to?.route.id?.startsWith('/lab')) return;
		cancel();
		leaving = to?.url.href ?? null;
	});
</script>

<svelte:head><title>{lab ? `${lab.building} · MyBicocca Lab` : 'MyBicocca Lab'}</title></svelte:head
>

<svelte:window
	onbeforeunload={(event) => {
		if (lab && lab.venue.waiting > 0) event.preventDefault();
	}}
/>

<div class="lab lab-theme" data-page-fill="viewport">
	<header data-top-bar bind:clientWidth={width}>
		<h1>
			<a
				href={resolve('/(site)')}
				{@attach tooltip(() => ({ text: 'All of MyBicocca Admin', side: 'bottom' }))}
			>
				<Brand name="lab" /><span class="sr-only">. Go to all of MyBicocca Admin</span>
			</a>
		</h1>
		<nav aria-label="Lab">
			<a class="home" href={resolve('/(site)')}><IconHome aria-hidden="true" />Home</a>
			{#each pages as [path, name] (path)}
				<a
					href={resolve(path)}
					aria-current={page.url.pathname === resolve(path) ? 'page' : undefined}
				>
					{name}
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
		<Confirm
			bind:open={() => leaving !== null, (open) => !open && (leaving = null)}
			title="Leave before everything is saved?"
			action="Leave anyway"
			cancel="Stay"
			danger
			onconfirm={() => {
				sure = true;
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- it is where the click was going
				if (leaving) void goto(leaving);
			}}
		>
			<p>
				Your last changes haven't reached the server yet, and would be lost. They are sent by
				themselves once it answers.
			</p>
		</Confirm>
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
		/* Around every entry of the menu: beside it, above and below. */
		--room: 9px;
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

	h1 a {
		display: grid;
		border-radius: 8px;
	}

	nav {
		display: flex;
		gap: var(--room);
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

	nav a:hover {
		background: var(--surface-hover);
		color: var(--text);
	}

	nav a[aria-current] {
		background: var(--container);
		color: var(--on-container);
	}

	/* It leaves the Lab, which the line after it says. */
	.home {
		position: relative;
		grid-auto-flow: column;
		gap: 6px;
		margin-inline-end: 9px;
	}

	.home::after {
		position: absolute;
		inset: 8px -9px 8px auto;
		inline-size: 1px;
		background: var(--border-strong);
		content: '';
	}

	.home > :global(svg) {
		inline-size: 20px;
		block-size: 20px;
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

	/* The menu, six faces and the longest state don't fit beside the logo. */
	@media (max-width: 980px) {
		header {
			--room: 8px;
			flex-wrap: wrap;
			row-gap: var(--room);
			padding: 4px 8px var(--room) 16px;
		}

		.now {
			gap: 8px;
			padding-inline-end: 6px;
		}

		nav {
			order: 1;
			flex-basis: 100%;
			margin-inline-start: -8px;
		}
	}

	@media (max-width: 640px) {
		nav {
			justify-content: space-between;
		}

		nav a {
			min-block-size: 44px;
		}
	}

	@media (max-width: 400px) {
		nav a {
			padding-inline: 10px;
		}
	}
</style>
