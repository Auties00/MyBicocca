<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import {
		NEW_PEOPLE_TAG,
		type Device,
		type Person,
		type Tag
	} from '@mybicocca/lab-server/protocol';
	import { may, NO_RIGHTS, VIEWER_RIGHTS } from '@mybicocca/lab-server/rights';
	import { onDestroy, tick } from 'svelte';
	import { flip } from 'svelte/animate';
	import { on } from 'svelte/events';
	import IconDone from '~icons/material-symbols/check';
	import IconHandle from '~icons/material-symbols/drag-indicator';
	import IconTag from '~icons/material-symbols/sell-outline';
	import IconEdit from '~icons/material-symbols/edit-outline';
	import IconPeople from '~icons/material-symbols/group-outline';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import type { Figure } from '#lib/ui/figure.ts';
	import Ghost from '#lib/ui/Ghost.svelte';
	import Online from '#lib/ui/Online.svelte';
	import PageHead from '#lib/ui/PageHead.svelte';
	import { spring } from '#lib/ui/spring.ts';
	import { still } from '#lib/ui/still.ts';
	import { ApiError } from '#lib/api.ts';
	import { placed, sameOrder, stepped, type Place } from './arranging.ts';
	import { tagsOf } from './crowd.ts';
	import { demoMembers, demoSite } from './demo.ts';
	import Self from './People.svelte';
	import Profile from './Profile.svelte';
	import type { Site } from './site.svelte.ts';
	import TagChip from './TagChip.svelte';
	import TagPicker from './TagPicker.svelte';
	import { lastSeen } from '#lib/when.ts';

	let { site }: { site: Site } = $props();

	const { me, account } = $derived(site);
	const sees = $derived(site.may('people', 'view'));
	const manages = $derived(site.may('people', 'edit'));
	const id = $props.id();

	let people = $state.raw<Person[]>();
	/** The list as the server has it, for when a change can't be saved. */
	let saved: Person[] | undefined;
	let tags = $state.raw<Tag[]>([]);
	let devices = $state.raw<Device[]>([]);
	let problem = $state<string>();
	let editing = $state(false);
	/** Where someone is being moved to, until it is saved. */
	let place = $state.raw<Place | null>(null);
	/** The one in the hand, and how far the pointer took them. */
	let held = $state.raw<{ email: string; x: number; y: number; width: number } | null>(null);
	/** What went wrong with someone's tags, shown where they were changed. */
	let refused = $state.raw<{ email: string; why: string }>();
	let changing = $state<string | null>(null);
	/** For screen readers. */
	let said = $state('');

	const NEW_FOR_MS = 7 * 86_400_000;

	const shown = $derived(people && place ? placed(people, place) : people);
	const nameOf = (p: Person) => p.name ?? p.email;
	const heldPerson = $derived(held && shown?.find((p) => p.email === held!.email));
	const online = $derived(new Set(site.present.map((p) => p.id)));
	const isNew = (p: Person) => p.cameAtMs !== null && Date.now() - p.cameAtMs < NEW_FOR_MS;

	const figures = $derived.by((): Figure[] => {
		const all = people ?? [];
		const fresh = all.filter(isNew).length;
		const here = all.filter((p) => online.has(p.email)).length;
		return [
			{ value: `${all.length}`, text: all.length === 1 ? 'person' : 'people' },
			...(site.may('map', 'view') ? [{ value: `${here}`, text: 'in the Lab now' }] : []),
			...(fresh > 0 ? [{ value: `${fresh}`, text: 'new this week' }] : [])
		];
	});

	/** A tag that was just given springs in; the ones that were there when the page opened don't. */
	function pop(node: Element) {
		if (still()) return { duration: 0 };
		const { duration, easing } = spring(0.55, 500);
		node.animate([{ scale: 0.4 }, { scale: 1 }], { duration, easing });
		return { duration: 150, css: (t: number) => `opacity: ${t}` };
	}

	let asked = 0;
	let saving = 0;

	async function load() {
		const mine = ++asked;
		try {
			const all = await Promise.all([
				account.people(),
				account.tags(),
				site.may('phones', 'view') ? account.devices() : []
			]);
			// While something is being saved the answer may be from before it.
			if (mine !== asked || saving > 0) return;
			[people, tags, devices] = all;
			saved = people;
			problem = undefined;
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			if (mine === asked)
				problem = `${people ? 'The list may be out of date' : "The list didn't load"}: ${e.message}`;
		}
	}

	$effect(() => {
		// Asked again now and then, and after someone changed.
		void site.profiles;
		if (sees) void load();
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
			await account.arrange({ order: next.map((p) => p.email), tags: [] });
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

	/** The list shows it before the server has answered. Without `admin` that stays as it is. */
	async function give({ email }: Person, ids: string[], admin?: false) {
		refused = undefined;
		const before = people;
		people = people?.map((p) =>
			p.email === email ? { ...p, tags: ids, admin: admin ?? p.admin } : p
		);
		saving++;
		try {
			await account.arrange({ order: [], tags: [{ email, tags: ids, admin }] });
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			people = before;
			refused = { email, why: `It wasn't saved: ${e.message}` };
		}
		saving--;
		await load();
	}

	/** The question it was asked with says so if it fails. */
	async function raise({ email, tags }: Person) {
		await account.arrange({ order: [], tags: [{ email, tags, admin: true }] });
		await load();
	}

	/** Why nobody, or not this person, changes what someone may do. */
	function barred({ email, admin, fixed }: Person): string | undefined {
		if (fixed) return "The server's own settings make them an admin";
		if (email === me.id) return 'Someone else has to change what you may do';
		if (admin && !me.person?.admin) return 'Only an admin can change an admin';
		return undefined;
	}

	/** Puts everyone back where they were. */
	function letGo(): void {
		clearTimeout(pause);
		place = held = null;
		stopDragging?.();
	}

	/** The tile that moved keeps the keyboard's place. */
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
		place = next;
		const now = placed(people!, next);
		const at = now.findIndex((p) => p.email === person.email) + 1;
		said = `${nameOf(person)}: ${at} of ${now.length}`;
		void focus(person.email);
		pause = setTimeout(keep, SETTLED_MS);
	}

	let lists = $state<HTMLElement>();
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
			const top = area.getBoundingClientRect().top;
			// Where they will be, whatever is still sliding there.
			const after = [...area.querySelectorAll<HTMLElement>('li[data-email]')].find(
				(li) =>
					li.dataset.email !== person.email && top + li.offsetTop + li.offsetHeight / 2 > middle
			);
			const before = after?.dataset.email ?? null;
			if (place?.email !== person.email || place.before !== before)
				place = { email: person.email, before };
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
				void keep();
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
		if (place && !held) void keep();
		stopDragging?.();
	});

	/** What they can still do through a phone. */
	function leftWith({ logins, rights }: Person): string | undefined {
		if (may(rights, 'map', 'edit')) return undefined;
		const n = devices.filter((d) => logins.includes(d.pairedBy)).length;
		if (n === 0) return undefined;
		const which = n === 1 ? 'The phone or computer' : `The ${n} phones or computers`;
		return `${which} they paired can still change the map until you remove ${n === 1 ? 'it' : 'them'} in the Lab, under Phones.`;
	}
</script>

{#snippet tile(person: Person, inHand = false)}
	{@const { email, name, logins, picture, admin, fixed, seenAtMs } = person}
	{@const why = barred(person)}
	{@const emails = name ? logins : logins.slice(1)}
	{@const held = tagsOf(person.tags, tags)}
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
			picture={picture ? account.pictureUrl(picture) : undefined}
			size={56}
		/>
		{#if online.has(email)}<Online />{/if}
	</div>
	<div class="who">
		<h3>
			{nameOf(person)}{#if email === me.id}<span class="pill">You</span
				>{:else if isNew(person)}<span class="pill">New</span>{/if}
		</h3>
		{#if emails.length > 0}<p>{emails.join(', ')}</p>{/if}
	</div>
	<div class="tags">
		{#if admin}<span in:pop><TagChip {fixed} /></span>{/if}
		{#each held as tag (tag.id)}
			<!-- An admin had to come in as someone new too. -->
			{#if !admin || tag.id !== NEW_PEOPLE_TAG}<span in:pop><TagChip {tag} /></span>{/if}
		{:else}
			{#if !admin}<span class="none">No tags, so nothing to see</span>{/if}
		{/each}
	</div>
	<p class="seen">
		{#if online.has(email)}
			<span class="here">In the Lab now</span>
		{:else}
			{lastSeen(seenAtMs)}
		{/if}
	</p>
	{#if editing}
		<div class="actions">
			{#if why}
				<Button variant="quiet" icon={IconTag} disabled label={why} />
			{:else if inHand}
				<Button variant="quiet" icon={IconTag} label="Tags" />
			{:else}
				<TagPicker
					crowd={site}
					{person}
					{tags}
					note={leftWith(person)}
					problem={refused?.email === email ? refused.why : undefined}
					onchange={(ids) => void give(person, ids)}
					onadmin={me.person?.admin
						? (on) => (on ? raise(person) : give(person, person.tags, false))
						: undefined}
				/>
			{/if}
			<Button
				variant="quiet"
				icon={IconEdit}
				label="Change the name, picture or logins of {nameOf(person)}"
				onclick={() => (changing = email)}
			/>
		</div>
	{/if}
{/snippet}

<div class="page">
	<PageHead
		look="people"
		icon={IconPeople}
		shape="flower"
		title="People"
		figures={people ? figures : sees && !problem ? null : []}
	>
		{#snippet about()}
			{#if !sees}
				Your tags don't let you see who else comes here. Your own name and picture are yours to
				change.
			{:else if manages}
				Cloudflare decides who gets in. Someone new gets the tag
				{tags.find((t) => t.id === NEW_PEOPLE_TAG)?.name ?? 'Viewer'}, and under Edit you give them
				others{me.person?.admin ? ' or make them an admin' : ''}. If someone signs in with two
				emails, link them there too.
			{:else}
				Everyone who has signed in, and the tags that say what they may do.
			{/if}
		{/snippet}
		{#snippet aside()}
			{#if !manages}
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
		{/snippet}
	</PageHead>

	{#if problem}
		<p class="problem" role="alert">
			{problem}.
			{#if !people}<Button onclick={load}>Try again</Button>{/if}
		</p>
	{/if}
	<p class="sr-only" role="status">{said}</p>
	<p class="sr-only" id="{id}-how">Drag it, or press the up and down arrows.</p>

	{#if shown}
		<ul role="list" class={['m-rows', { holding: held, editing }]} bind:this={lists}>
			{#each shown as person (person.email)}
				<li
					class={{ away: held?.email === person.email }}
					data-email={person.email}
					animate:flip={{ duration: still() ? 0 : 180 }}
				>
					{@render tile(person)}
				</li>
			{/each}
		</ul>
		{#if shown.length === 1}
			<p>People you let in through Cloudflare show up here after their first visit.</p>
		{/if}
		{#if held && heldPerson}
			<div
				class="hand editing"
				style:inline-size="{held.width}px"
				style:translate="{held.x}px {held.y}px"
				aria-hidden="true"
				inert
			>
				{@render tile(heldPerson, true)}
			</div>
		{/if}
	{:else if sees && !problem}
		<Ghost label="Loading the people" height={240} />
	{/if}
</div>

<Profile crowd={site} bind:who={changing} onchanged={() => void site.refresh()} />

{#snippet preview()}
	{@const alone = { members: demoMembers().slice(0, 1) }}
	{@const some = demoSite({ ...NO_RIGHTS, map: 'view', people: 'edit' })}
	{#each [demoSite(), some, demoSite(undefined, alone), demoSite(VIEWER_RIGHTS)] as one, i (i)}
		<div style="margin-inline: -24px; padding: 24px; background: var(--bg)">
			<Self site={one} />
		</div>
	{/each}
{/snippet}

<style>
	.page {
		--ghost: var(--surface);
		--ghost-round: var(--r-lg);
		display: grid;
		gap: 16px;
		inline-size: min(1080px, 100%);
		margin-inline: auto;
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

	ul {
		position: relative;
	}

	.holding {
		cursor: grabbing;
		user-select: none;
	}

	li,
	.hand {
		display: grid;
		grid-template-columns: auto minmax(0, 5fr) minmax(0, 4fr) 128px;
		align-items: center;
		gap: 4px 16px;
		min-block-size: 76px;
		padding: 10px 18px 10px 14px;
	}

	.editing > li,
	.hand {
		grid-template-columns: auto auto minmax(0, 5fr) minmax(0, 4fr) 128px auto;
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
		border-radius: var(--r-md);
		position: fixed;
		inset: 0 auto auto 0;
		z-index: var(--z-band);
		background: var(--surface-raised);
		box-shadow: var(--elev-overlay);
		pointer-events: none;
	}

	.handle {
		display: grid;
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
	}

	.who {
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	h3 {
		font: var(--type-ui-strong);
	}

	.pill {
		margin-inline-start: 8px;
		padding: 1px 8px;
		border-radius: 8px;
		background: var(--label);
		color: var(--on-label);
		font: var(--type-label);
	}

	.who p,
	.seen,
	.none {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}

	.tags > span {
		display: flex;
	}

	.seen {
		text-align: end;
	}

	.here {
		color: var(--success);
	}

	.actions {
		display: flex;
		margin-inline-end: -8px;
	}

	@media (max-width: 760px) {
		li {
			grid-template-columns: auto minmax(0, 1fr);
		}

		.editing > li,
		.hand {
			grid-template-columns: auto auto minmax(0, 1fr) auto;
		}

		li > .tags,
		li > .seen,
		.hand > .tags,
		.hand > .seen {
			grid-column: 2 / -1;
			text-align: start;
		}

		.editing > li > :is(.tags, .seen),
		.hand > :is(.tags, .seen) {
			grid-column-start: 3;
		}

		.actions {
			grid-area: 1 / 4;
		}
	}
</style>
