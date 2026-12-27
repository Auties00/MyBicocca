<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Device, Person, Role } from '@mybicocca/lab-server/protocol';
	import { onDestroy, tick } from 'svelte';
	import { flip } from 'svelte/animate';
	import { on } from 'svelte/events';
	import IconDone from '~icons/ph/check-bold';
	import IconHandle from '~icons/ph/dots-six-vertical-bold';
	import IconLock from '~icons/ph/lock-simple-fill';
	import IconEdit from '~icons/material-symbols/edit-rounded';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import Online from '#lib/ui/Online.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { still } from '#lib/ui/still.ts';
	import { ApiError } from './api.ts';
	import { among, placed, sameOrder, stepped, type Place } from './arranging.ts';
	import { demoLab } from './demo.ts';
	import type { Lab } from './lab.ts';
	import Self from './People.svelte';
	import Profile from './Profile.svelte';
	import { lastSeen } from './when.ts';

	let { lab }: { lab: Lab } = $props();

	const { readonly, me, venue, account, api } = $derived(lab);
	const id = $props.id();

	let people = $state.raw<Person[]>();
	/** The list as the server has it, for when a change can't be saved. */
	let saved: Person[] | undefined;
	let devices = $state.raw<Device[]>([]);
	let problem = $state<string>();
	let editing = $state(false);
	/** Where someone is being moved to, until it is saved. */
	let place = $state.raw<Place | null>(null);
	/** The one in the hand, and how far the pointer took them. */
	let held = $state.raw<{ email: string; x: number; y: number; width: number } | null>(null);
	/** Someone about to change groups. */
	let asking = $state.raw<{ person: Person; role: Role } | null>(null);
	let wants = $state(false);
	let changing = $state<string | null>(null);
	/** For screen readers. */
	let said = $state('');

	const ROLES: { role: Role; title: string }[] = [
		{ role: 'editor', title: 'Editors' },
		{ role: 'viewer', title: 'Viewers' }
	];

	const shown = $derived(people && place ? placed(people, place) : people);
	const nameOf = (p: Person) => p.name ?? p.email;
	const heldPerson = $derived(held && shown?.find((p) => p.email === held!.email));
	const online = $derived(
		new Set(venue.link === 'live' ? venue.people.map((p) => p.id) : undefined)
	);

	/** Why someone can't be a viewer, if so. */
	function stays({ email, always, name }: Person): string | null {
		if (email === me.id) return "You can't make yourself a viewer: another editor has to";
		return always ? `${name ?? email} is always an editor` : null;
	}

	let asked = 0;
	let saving = 0;

	async function load() {
		const mine = ++asked;
		try {
			const all = await Promise.all([account.people(), account.devices()]);
			// While something is being saved the answer may be from before it.
			if (mine !== asked || saving > 0) return;
			const moving = people?.find((p) => p.email === place?.email);
			[people, devices] = all;
			saved = people;
			problem = undefined;
			if (moving && people.find((p) => p.email === moving.email)?.role !== moving.role) {
				letGo();
				wants = false;
				problem = `Someone else has just moved ${nameOf(moving)}`;
			}
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			if (mine === asked)
				problem = `${people ? 'The list may be out of date' : "The list didn't load"}: ${e.message}`;
		}
	}

	/** Who is here, but not what they have open. */
	const here = $derived(venue.people.map((p) => p.id).join());

	$effect(() => {
		// Someone came, or changed the list or a profile.
		void here;
		void venue.profiles;
		void venue.link;
		if (!readonly) void load();
	});

	/** Saves the order at once; the list already shows it. */
	async function keep() {
		clearTimeout(pause);
		if (!people || !place) return;
		const next = placed(people, place);
		place = null;
		if (sameOrder(people, next)) return;
		people = next;
		saving++;
		let failed: string | undefined;
		try {
			await account.arrange({ order: next.map((p) => p.email), roles: [] });
			saved = next;
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			failed = `The new order wasn't saved: ${e.message}`;
		}
		saving--;
		if (failed && saving === 0) people = saved;
		await load();
		problem = failed ?? problem;
	}

	async function changeRole() {
		const { person, role } = asking!;
		const next = placed(people!, place!);
		saving++;
		try {
			await account.arrange({
				order: next.map((p) => p.email),
				roles: [{ email: person.email, role }]
			});
			people = saved = next;
			place = null;
		} finally {
			saving--;
		}
		void load();
	}

	/** Puts everyone back where they were. */
	function letGo(): void {
		clearTimeout(pause);
		place = held = null;
		stopDragging?.();
	}

	/** Keeps the move, asking first if it changes what they may do. */
	function drop(): void {
		const person = people?.find((p) => p.email === place?.email);
		if (!person || !place) letGo();
		else if (person.role === place.role) void keep();
		else {
			asking = { person, role: place.role };
			wants = true;
		}
	}

	function answered(open: boolean): void {
		wants = open;
		if (open) return;
		const { person } = asking!;
		if (place) said = `${nameOf(person)} is back where they were`;
		letGo();
		void focus(person.email);
	}

	/** Moving a tile to another list makes it anew, and takes the keyboard's place with it. */
	async function focus(email: string) {
		await tick();
		document.getElementById(`${id}-${email}`)?.focus({ preventScroll: false });
	}

	let pause: ReturnType<typeof setTimeout> | undefined;
	const SETTLED_MS = 900;

	function keydown(event: KeyboardEvent, person: Person) {
		if (event.key === 'Escape' && place && !held) {
			event.stopPropagation();
			letGo();
			said = `${nameOf(person)} is back where they were`;
			void focus(person.email);
			return;
		}
		const step = { ArrowDown: 1, ArrowUp: -1 }[event.key] as 1 | -1 | undefined;
		if (!step || !shown || held) return;
		event.preventDefault();
		clearTimeout(pause);
		if (place && place.email !== person.email) void keep();
		const next = stepped(shown, person.email, step);
		if (!next) return;
		const kept = next.role === 'viewer' && stays(person);
		if (kept) {
			said = kept;
			pause = setTimeout(keep, SETTLED_MS);
			return;
		}
		place = next;
		const now = placed(people!, next);
		const theirs = among(now, next.role);
		const at = theirs.findIndex((p) => p.email === person.email) + 1;
		said = `${nameOf(person)}: ${at} of ${theirs.length} among the ${next.role}s`;
		void focus(person.email);
		if (people!.find((p) => p.email === person.email)!.role !== next.role) drop();
		else pause = setTimeout(keep, SETTLED_MS);
	}

	let lists = $state<HTMLElement>();
	/** What a locked person was dragged to, to say why not. */
	let barred = $state(false);
	let stopDragging: (() => void) | null = null;
	const EDGE = 72;

	function scrollerOf(node: HTMLElement): HTMLElement {
		for (let up = node.parentElement; up; up = up.parentElement)
			if (/auto|scroll/.test(getComputedStyle(up).overflowY) && up.scrollHeight > up.clientHeight)
				return up;
		return document.documentElement;
	}

	function pickUp(event: PointerEvent & { currentTarget: HTMLElement }, person: Person) {
		if (event.button !== 0 || held || !lists) return;
		// One moved by the keyboard a moment ago is saved first.
		if (place) void keep();
		const tile = event.currentTarget.closest('li')!;
		const box = tile.getBoundingClientRect();
		const grip = { x: event.clientX - box.left, y: event.clientY - box.top };
		const area = lists;
		const scroller = scrollerOf(area);
		let at = { x: event.clientX, y: event.clientY };
		let frame = 0;

		/** Finds the place under the tile in the hand. */
		const aim = () => {
			held = { email: person.email, x: at.x - grip.x, y: at.y - grip.y, width: box.width };
			const middle = at.y - grip.y + box.height / 2;
			const outside = (v: number, from: number, to: number) => Math.max(from - v, v - to, 0);
			// The column first: next to a long list, the room under a short one still belongs to it.
			const [nearest] = [...area.querySelectorAll<HTMLElement>('section')].sort((one, other) => {
				const [a, b] = [one.getBoundingClientRect(), other.getBoundingClientRect()];
				return (
					outside(at.x, a.left, a.right) - outside(at.x, b.left, b.right) ||
					outside(middle, a.top, a.bottom) - outside(middle, b.top, b.bottom)
				);
			});
			let role = nearest.dataset.role as Role;
			barred = role === 'viewer' && !!stays(person);
			if (barred) role = 'editor';
			const list = area.querySelector<HTMLElement>(`section[data-role=${role}] ul`)!;
			// Where they will be, whatever is still sliding there.
			const top = list.getBoundingClientRect().top;
			const after = [...list.querySelectorAll<HTMLElement>('li[data-email]')].find(
				(li) =>
					li.dataset.email !== person.email && top + li.offsetTop + li.offsetHeight / 2 > middle
			);
			const before = after?.dataset.email ?? null;
			if (place?.role !== role || place.before !== before)
				place = { email: person.email, role, before };
		};

		const scroll = () => {
			const view =
				scroller === document.documentElement
					? { top: 0, bottom: innerHeight }
					: scroller.getBoundingClientRect();
			const deep = Math.max(view.top + EDGE - at.y, 0) - Math.max(at.y - view.bottom + EDGE, 0);
			if (deep !== 0) {
				scroller.scrollTop -= Math.sign(deep) * Math.min(Math.abs(deep), EDGE) * 0.2;
				aim();
			}
			frame = requestAnimationFrame(scroll);
		};

		// The list stays when the tile is made anew in the other group, so it follows the pointer.
		area.setPointerCapture(event.pointerId);
		const mine = (e: PointerEvent) => e.pointerId === event.pointerId;
		const stops = [
			on(area, 'pointermove', (e) => {
				if (!mine(e)) return;
				at = { x: e.clientX, y: e.clientY };
				aim();
			}),
			on(area, 'pointerup', (e) => {
				if (!mine(e)) return;
				stopDragging?.();
				held = null;
				drop();
			}),
			on(area, 'pointercancel', (e) => mine(e) && letGo()),
			on(
				window,
				'keydown',
				(e) => {
					if (e.key !== 'Escape') return;
					e.preventDefault();
					e.stopPropagation();
					letGo();
				},
				{ capture: true }
			)
		];
		stopDragging = () => {
			stopDragging = null;
			barred = false;
			cancelAnimationFrame(frame);
			stops.forEach((stop) => stop());
			if (area.hasPointerCapture(event.pointerId)) area.releasePointerCapture(event.pointerId);
		};
		event.preventDefault();
		event.currentTarget.focus({ preventScroll: true });
		aim();
		frame = requestAnimationFrame(scroll);
	}

	onDestroy(() => {
		if (place && !wants && !held) void keep();
		stopDragging?.();
	});

	function leftWith({ logins }: Person): string {
		const n = devices.filter((d) => logins.includes(d.pairedBy)).length;
		if (n === 0) return '';
		const which = n === 1 ? 'The phone or computer' : `The ${n} phones or computers`;
		return `${which} they paired can still make changes until you remove ${n === 1 ? 'it' : 'them'} under Phones.`;
	}
</script>

{#snippet tile(person: Person, inHand = false)}
	{@const { email, name, picture, logins, always, seenAtMs } = person}
	{@const emails = name ? logins : logins.slice(1)}
	{#if editing}
		<button
			id={inHand ? undefined : `${id}-${email}`}
			class="handle"
			aria-label="Move {nameOf(person)}"
			aria-describedby="{id}-how"
			onpointerdown={(e) => pickUp(e, person)}
			onkeydown={(e) => keydown(e, person)}
		>
			<IconHandle aria-hidden="true" />
		</button>
	{/if}
	<div class="face">
		<Avatar
			id={email}
			name={nameOf(person)}
			picture={picture ? api.pictureUrl(picture) : undefined}
			size={44}
		/>
		{#if online.has(email)}<Online />{/if}
	</div>
	<div class="who">
		<h4>
			{nameOf(person)}{#if email === me.id}<span class="you">You</span>{/if}
		</h4>
		{#if emails.length > 0}<p>{emails.join(', ')}</p>{/if}
	</div>
	<div class="state">
		{#if online.has(email)}
			<p class="here">Here now</p>
		{:else}
			<p>Last seen {lastSeen(seenAtMs)}</p>
		{/if}
		{#if always}
			<p
				class="always"
				{@attach tooltip(() => ({
					text: "Named in the server's own settings, so nobody can change it here"
				}))}
			>
				<IconLock aria-hidden="true" />Always an editor
			</p>
		{/if}
	</div>
	{#if editing}
		<Button
			variant="quiet"
			icon={IconEdit}
			label="Change the name, picture or logins of {nameOf(person)}"
			onclick={() => (changing = email)}
		/>
	{/if}
{/snippet}

<div class="page">
	<header>
		<div>
			<h2>People</h2>
			<p>
				{#if readonly}
					Only editors can see everyone and choose who edits. Your own name and picture are yours to
					change.
				{:else}
					Cloudflare decides who gets in. Someone new can look at everything here, and change it
					once you make them an editor. If someone signs in with two emails, link them under Edit.
				{/if}
			</p>
		</div>
		{#if readonly}
			<Button icon={IconEdit} onclick={() => (changing = me.id)}>Change your profile</Button>
		{:else if people}
			<Button
				icon={editing ? IconDone : IconEdit}
				variant={editing ? 'primary' : 'normal'}
				onclick={() => {
					if (place) void keep();
					editing = !editing;
				}}
			>
				{editing ? 'Done' : 'Edit'}
			</Button>
		{/if}
	</header>

	{#if problem}
		<p class="problem" role="alert">
			{problem}.
			{#if !people}<Button onclick={load}>Try again</Button>{/if}
		</p>
	{/if}
	<p class="sr-only" role="status">{said}</p>
	<p class="sr-only" id="{id}-how">
		Drag it, or press the up and down arrows. Past the last editor come the viewers.
	</p>

	{#if shown}
		<div class={['lists', { holding: held }]} bind:this={lists}>
			{#each ROLES as { role, title } (role)}
				{@const members = among(shown, role)}
				<section
					data-role={role}
					aria-labelledby="{id}-{role}"
					class={{ target: held && place?.role === role, barred: barred && role === 'viewer' }}
				>
					<h3 id="{id}-{role}">
						{title} <small>{members.length}</small>
						{#if held && heldPerson && role === 'viewer' && stays(heldPerson)}
							<span class="why"><IconLock aria-hidden="true" />{stays(heldPerson)}</span>
						{/if}
					</h3>
					<ul role="list">
						{#each members as person (person.email)}
							<li
								class={{ away: held?.email === person.email }}
								data-email={person.email}
								animate:flip={{ duration: still() ? 0 : 180 }}
							>
								{@render tile(person)}
							</li>
						{/each}
					</ul>
					{#if members.length === 0}
						<p class="nobody">
							{#if editing && role === 'viewer'}
								Nobody. Drag an editor here to let them only look.
							{:else}
								Nobody. People you let in through Cloudflare show up here after their first visit.
							{/if}
						</p>
					{/if}
				</section>
			{/each}
		</div>
		{#if held && heldPerson}
			<div
				class="hand"
				style:inline-size="{held.width}px"
				style:translate="{held.x}px {held.y}px"
				aria-hidden="true"
				inert
			>
				{@render tile(heldPerson, true)}
			</div>
		{/if}
	{:else if !readonly && !problem}
		<div class="lists" aria-busy="true" aria-label="Loading the people">
			{#each ROLES as { role, title } (role)}
				<section>
					<h3>{title}</h3>
					<ul>
						<li class="ghost"></li>
						<li class="ghost"></li>
					</ul>
				</section>
			{/each}
		</div>
	{/if}
</div>

<Confirm
	bind:open={() => wants, answered}
	title={asking?.role === 'viewer'
		? `Make ${nameOf(asking.person)} a viewer?`
		: `Make ${asking ? nameOf(asking.person) : ''} an editor?`}
	action={asking?.role === 'viewer' ? 'Make viewer' : 'Make editor'}
	danger={asking?.role === 'viewer'}
	onconfirm={changeRole}
>
	{#if asking?.role === 'viewer'}
		<p>They will only be able to look. {leftWith(asking.person)}</p>
	{:else}
		<p>They can then change everything here, pair phones and choose who edits.</p>
	{/if}
</Confirm>
<Profile {lab} bind:who={changing} />

{#snippet preview()}
	{@const alone = { role: 'editor', always: true, seenAtMs: Date.now(), name: null, picture: null }}
	{#each [demoLab(), demoLab( [], { members: [{ ...alone, email: 'editor@example.org', logins: ['editor@example.org'] } as Person] } ), demoLab( [], { readonly: true } )] as one, i (i)}
		<div style="margin-inline: -24px; padding: 24px; background: var(--bg)"><Self lab={one} /></div>
	{/each}
{/snippet}

<style>
	.page {
		display: grid;
		gap: 20px;
		inline-size: min(1080px, 100%);
		margin-inline: auto;
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		justify-content: space-between;
		gap: 12px 24px;
	}

	header p {
		max-inline-size: 62ch;
		margin-block-start: 4px;
	}

	h2 {
		font: var(--type-title-l);
	}

	p {
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}

	.problem {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 12px;
		color: var(--danger);
	}

	.lists {
		display: grid;
		align-items: start;
		gap: 16px;
	}

	.holding {
		cursor: grabbing;
		user-select: none;
	}

	section {
		min-inline-size: 0;
		padding: 6px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	.target {
		box-shadow: 0 0 0 2px var(--border-strong);
	}

	.barred ul {
		opacity: 0.45;
	}

	/* Says why, however far down the list. The page's own padding is above it. */
	.barred h3 {
		position: sticky;
		inset-block-start: -24px;
		z-index: 1;
		border-radius: var(--r-md);
		background: var(--surface);
	}

	h3 {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 8px;
		padding: 10px 12px 8px;
		font: var(--type-title-s);
	}

	h3 small {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.why {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin-inline-start: auto;
		color: var(--warning);
		font: var(--type-meta);
	}

	.why :global(svg),
	.always :global(svg) {
		flex: none;
		inline-size: 12px;
		block-size: 12px;
	}

	ul {
		position: relative;
		display: grid;
		transition: opacity 140ms;
	}

	li,
	.hand {
		display: flex;
		align-items: center;
		gap: 12px;
		min-block-size: 66px;
		padding: 9px 12px;
		border-radius: var(--r-md);
	}

	/* The place that waits for the one in the hand. */
	.away {
		background: var(--surface-sunken);
		box-shadow: inset 0 0 0 1.5px var(--border-strong);
	}

	.away > :global(*) {
		opacity: 0;
	}

	.hand {
		--ring: var(--surface-raised);
		position: fixed;
		inset: 0 auto auto 0;
		z-index: var(--z-band);
		background: var(--surface-raised);
		box-shadow: var(--elev-overlay);
		pointer-events: none;
	}

	.handle {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 32px;
		block-size: 44px;
		margin-inline: -8px -4px;
		border-radius: var(--r-xs);
		color: var(--text-muted);
		cursor: grab;
		touch-action: none;
	}

	.handle :global(svg) {
		inline-size: 20px;
		block-size: 20px;
	}

	@media (hover: hover) {
		.handle:hover {
			background: var(--surface-hover);
			color: var(--text);
		}
	}

	@media (pointer: coarse) {
		.handle {
			inline-size: 44px;
		}
	}

	.face {
		position: relative;
		display: grid;
		flex: none;
	}

	.who {
		flex: 1;
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	h4 {
		font: var(--type-ui-strong);
	}

	.you {
		margin-inline-start: 8px;
		padding: 1px 8px;
		border-radius: 8px;
		background: var(--container);
		color: var(--on-container);
		font: var(--type-label);
	}

	.who p,
	.state p {
		font: var(--type-meta);
	}

	.state {
		display: grid;
		flex: none;
		justify-items: end;
		gap: 2px;
	}

	.always {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.state .here {
		color: var(--success);
	}

	.nobody {
		padding: 12px 12px 18px;
	}

	.ghost {
		margin: 3px;
		background: var(--surface-hover);
		animation: wait 1.2s ease-in-out infinite alternate;
	}

	@keyframes wait {
		to {
			opacity: 0.45;
		}
	}

	@media (min-width: 960px) {
		.lists {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (max-width: 480px) {
		li,
		.hand {
			flex-wrap: wrap;
			row-gap: 0;
		}

		.state {
			order: 1;
			flex-basis: 100%;
			display: flex;
			flex-wrap: wrap;
			gap: 0 14px;
			padding-inline-start: 56px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.ghost {
			animation: none;
		}
	}
</style>
