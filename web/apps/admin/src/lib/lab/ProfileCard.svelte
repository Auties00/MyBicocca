<script lang="ts" module>
	export { preview };

	const sample = $state<{ who: string | null }>({ who: null });

	/** A shape for each colour of a person. Each leaves room for the picture in it. */
	const SHAPE_OF = [
		'cookie9',
		'sunny',
		'clover8',
		'cookie6',
		'softBurst',
		'pentagon',
		'verySunny',
		'cookie4'
	] as const;
</script>

<script lang="ts">
	import type { Person, Tag } from '@mybicocca/lab-server/protocol';
	import { untrack } from 'svelte';
	import IconX from '~icons/material-symbols/close';
	import IconEdit from '~icons/material-symbols/edit-outline';
	import IconHere from '~icons/material-symbols/location-on-outline';
	import IconFind from '~icons/material-symbols/my-location-outline';
	import IconSeen from '~icons/material-symbols/schedule-outline';
	import { tagsOf } from '#lib/people/crowd.ts';
	import Profile from '#lib/people/Profile.svelte';
	import TagChip from '#lib/people/TagChip.svelte';
	import { HUES, hueOf } from '#lib/ui/avatar.ts';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Online from '#lib/ui/Online.svelte';
	import Shape from '#lib/ui/Shape.svelte';
	import ShapeBadge from '#lib/ui/ShapeBadge.svelte';
	import { ApiError } from '#lib/api.ts';
	import { DEMO_PROFILES } from '#lib/people/demo.ts';
	import { demoLab } from './demo.ts';
	import Face from './Face.svelte';
	import { crowdOf, type Lab } from './lab.ts';
	import { whereabouts } from './others.ts';
	import Self from './ProfileCard.svelte';
	import { lastSeen } from '#lib/when.ts';

	interface Props {
		lab: Lab;
		/** One of the emails of the person to show; null while the dialog is closed. */
		who: string | null;
		/** Opens the map, if another page is open. */
		onmap?: () => void;
	}

	/** Who someone is. Their profile is changed on top of this, and then this is there again. */
	let { lab, who = $bindable(), onmap }: Props = $props();

	const { venue, account, editor, me } = $derived(lab);
	const seesPeople = $derived(lab.may('people', 'view'));

	/** Stays while the dialog fades. */
	let shown = $state('');
	/** Whose profile is being changed. */
	let changing = $state<string | null>(null);
	/** Everyone and what they may do, for those who get to know. */
	let people = $state.raw<Person[]>();
	let tags = $state.raw<Tag[]>([]);
	let failed = $state(false);

	const known = $derived(
		venue.profiles.get(shown) ?? { email: shown, name: null, logins: [shown] }
	);
	const mine = $derived(known.email === me.id);
	/** A long one breaks before its @. */
	const [login, domain] = $derived(known.email.split(/(?=@)/));
	const emails = $derived(known.name ? known.logins : known.logins.slice(1));
	const person = $derived(people?.find((p) => p.email === known.email));
	const here = $derived(
		venue.link === 'live' ? venue.people.find((p) => known.logins.includes(p.id)) : undefined
	);

	const theirs = $derived(person ? tagsOf(person.tags, tags) : mine ? (me.tags ?? []) : []);
	const admin = $derived([person ?? (mine ? me.person : undefined)].find((p) => p?.admin));
	/** What is still to come, or never will. */
	const missing = $derived(failed ? "It didn't load" : people ? 'Not in the list of people' : '…');

	const finds = $derived(!!here?.at && !mine);
	const changes = $derived(mine || lab.may('people', 'edit'));

	let asked = 0;

	$effect(() => {
		if (who === null) return;
		shown = who;
		untrack(() => void load());
	});

	async function load() {
		const now = ++asked;
		failed = false;
		if (!seesPeople) return;
		try {
			const all = await Promise.all([account.people(), account.tags()]);
			if (now === asked) [people, tags] = all;
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			if (now === asked) failed = true;
		}
	}

	function visit() {
		who = null;
		editor.visited = { who: here!.id, at: here!.at! };
		onmap?.();
	}
</script>

<Dialog bind:open={() => who !== null, (open) => !open && (who = null)} width={380}>
	{#snippet header(id)}
		<div class="person">
			<div class="face">
				<Shape shape={SHAPE_OF[HUES.indexOf(hueOf(known.email))]} turns={!!here} />
				<div class="picture">
					<Face {lab} who={{ kind: 'person', id: known.email, name: known.email }} size={124} />
					{#if here}<Online size={22} />{/if}
				</div>
			</div>
			<div>
				<h2 {id} class={{ email: !known.name }}>
					{#if known.name}{known.name}{:else}{login}<wbr />{domain}{/if}
				</h2>
				{#each emails as email (email)}<p>{email}</p>{/each}
			</div>
			{#if mine || seesPeople}
				<div class="tags">
					{#if mine}<span class="you">You</span>{/if}
					{#if admin}<TagChip fixed={admin.fixed} />{/if}
					{#each theirs as tag (tag.id)}
						<TagChip {tag} />
					{:else}
						{#if !admin}<span class="no">{mine || person ? 'No tags yet' : missing}</span>{/if}
					{/each}
				</div>
			{/if}
		</div>
	{/snippet}

	{#if here || seesPeople}
		<div class={['seen', { here }]}>
			<ShapeBadge
				shape={here ? 'cookie9' : 'cookie4'}
				icon={here ? IconHere : IconSeen}
				size={44}
			/>
			<div>
				<b>{here ? 'Here now' : 'Last seen'}</b>
				<p>{here ? whereabouts(venue, here.at) : person ? lastSeen(person.seenAtMs) : missing}</p>
			</div>
		</div>
	{/if}
	{#if finds || changes}
		<div class="actions">
			{#if finds}
				<Button variant="primary" icon={IconFind} onclick={visit}>Show on the map</Button>
			{/if}
			{#if changes}
				<Button icon={IconEdit} onclick={() => (changing = known.email)}>Edit profile</Button>
			{/if}
		</div>
	{/if}
	<!-- The last one, so that the keyboard starts with what one is here for. -->
	<div class="close">
		<Button variant="quiet" icon={IconX} label="Close" onclick={() => (who = null)} />
	</div>
</Dialog>
<Profile crowd={crowdOf(lab)} bind:who={changing} onchanged={() => void load()} />

{#snippet preview()}
	<div style="display: flex; flex-wrap: wrap; gap: 8px">
		{#each DEMO_PROFILES as one (one.email)}
			<Button onclick={() => (sample.who = one.email)}>{one.name ?? one.email}</Button>
		{/each}
	</div>
	<Self lab={demoLab()} bind:who={sample.who} />
{/snippet}

<style>
	/* As wide as the dialog. */
	.person {
		display: grid;
		justify-items: center;
		gap: 12px;
		margin: -22px -22px 0;
		padding: 22px 22px 6px;
		background: linear-gradient(
			color-mix(in srgb, var(--container) 62%, var(--surface-raised)),
			transparent 78%
		);
		text-align: center;
	}

	.face {
		--shape: color-mix(in srgb, var(--container), var(--on-container) 12%);
		--ring: var(--shape);
		display: grid;
		place-items: center;
		inline-size: 192px;
		block-size: 192px;
		margin-block-end: 2px;
	}

	.face > :global(*) {
		grid-area: 1 / 1;
	}

	/* The dot goes on the edge of the circle, not on the corner of its box. */
	.picture {
		--in: 7px;
		position: relative;
		z-index: 1;
		display: grid;
	}

	h2 {
		color: var(--text);
		font: var(--type-title-l);
		overflow-wrap: anywhere;
		text-wrap: balance;
	}

	.email {
		font-size: 1.125rem;
	}

	h2 + p {
		margin-block-start: 4px;
	}

	p {
		overflow-wrap: anywhere;
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-block-size: 22px;
	}

	.you {
		padding: 2.5px 8px;
		border-radius: 8px;
		background: var(--label);
		color: var(--on-label);
		font: var(--type-label);
	}

	.no {
		font: var(--type-meta);
	}

	.seen {
		--shape: var(--surface-hover);
		--ink: var(--text-muted);
		display: flex;
		align-items: center;
		gap: 14px;
		margin-block-start: 6px;
		padding: 12px 16px 12px 12px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}

	.here {
		--shape: #15462b;
		--ink: var(--success);
	}

	b {
		color: var(--text);
		font: var(--type-ui-strong);
	}

	.here b {
		color: var(--success);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.actions > :global(.button) {
		--round: 22px;
		flex: 1;
		min-block-size: 44px;
	}

	.close {
		position: absolute;
		inset: 12px 12px auto auto;
	}
</style>
