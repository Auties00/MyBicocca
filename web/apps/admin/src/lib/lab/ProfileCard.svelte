<script lang="ts" module>
	export { preview };

	const sample = $state<{ who: string | null }>({ who: null });
</script>

<script lang="ts">
	import type { Person, Tag } from '@mybicocca/lab-server/protocol';
	import { untrack } from 'svelte';
	import IconFind from '~icons/material-symbols/my-location-outline';
	import IconEdit from '~icons/material-symbols/edit-outline';
	import { tagsOf } from '#lib/people/crowd.ts';
	import TagChip from '#lib/people/TagChip.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Online from '#lib/ui/Online.svelte';
	import { ApiError } from '#lib/api.ts';
	import { DEMO_PROFILES } from '#lib/people/demo.ts';
	import { demoLab } from './demo.ts';
	import Face from './Face.svelte';
	import type { Lab } from './lab.ts';
	import { whereabouts } from './others.ts';
	import Self from './ProfileCard.svelte';
	import { lastSeen } from '#lib/when.ts';

	interface Props {
		lab: Lab;
		/** One of the emails of the person to show; null while the dialog is closed. */
		who: string | null;
		/** Opens the map, if another page is open. */
		onmap?: () => void;
		/** Changes the profile of the person with this email. */
		onchange?: (who: string) => void;
	}

	/** Who someone is. */
	let { lab, who = $bindable(), onmap, onchange }: Props = $props();

	const { venue, account, editor, me } = $derived(lab);
	const seesPeople = $derived(lab.may('people', 'view'));

	/** Stays while the dialog fades. */
	let shown = $state('');
	/** Everyone and what they may do, for those who get to know. */
	let people = $state.raw<Person[]>();
	let tags = $state.raw<Tag[]>([]);
	let failed = $state(false);

	const known = $derived(
		venue.profiles.get(shown) ?? { email: shown, name: null, logins: [shown] }
	);
	const mine = $derived(known.email === me.id);
	const emails = $derived(known.name ? known.logins : known.logins.slice(1));
	const person = $derived(people?.find((p) => p.email === known.email));
	const here = $derived(
		venue.link === 'live' ? venue.people.find((p) => known.logins.includes(p.id)) : undefined
	);

	const theirs = $derived(person ? tagsOf(person.tags, tags) : mine ? (me.tags ?? []) : []);
	const admin = $derived([person ?? (mine ? me.person : undefined)].find((p) => p?.admin));
	/** What is still to come, or never will. */
	const missing = $derived(failed ? "Didn't load" : people ? 'Not in the list' : '…');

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

<Dialog bind:open={() => who !== null, (open) => !open && (who = null)} width={340}>
	{#snippet header(id)}
		<div class="person">
			<div class="face">
				<Face {lab} who={{ kind: 'person', id: known.email, name: known.email }} size={104} />
				{#if here}<Online size={20} />{/if}
			</div>
			<div>
				<h2 {id}>
					{known.name ?? known.email}{#if mine}<span class="you">You</span>{/if}
				</h2>
				{#each emails as email (email)}<p>{email}</p>{/each}
			</div>
		</div>
	{/snippet}

	{#if mine || here || seesPeople}
		<dl>
			{#if mine || seesPeople}
				<div>
					<dt>Tags</dt>
					<dd class="tags">
						{#if admin}<TagChip fixed={admin.fixed} />{/if}
						{#each theirs as tag (tag.id)}
							<TagChip {tag} />
						{:else}
							{#if !admin}{mine || person ? 'None' : missing}{/if}
						{/each}
					</dd>
				</div>
			{/if}
			{#if here}
				<div>
					<dt class="now">Here now</dt>
					<dd>{whereabouts(venue, here.at)}</dd>
				</div>
			{:else if seesPeople}
				<div>
					<dt>Last seen</dt>
					<dd>{person ? lastSeen(person.seenAtMs) : missing}</dd>
				</div>
			{/if}
		</dl>
	{/if}
	<div class="actions">
		{#if here?.at && !mine}
			<Button icon={IconFind} onclick={visit}>Show on the map</Button>
		{/if}
		{#if onchange && (mine || lab.may('people', 'edit'))}
			<Button
				icon={IconEdit}
				onclick={() => {
					who = null;
					onchange(known.email);
				}}
			>
				Change
			</Button>
		{/if}
		<Button variant="quiet" onclick={() => (who = null)}>Close</Button>
	</div>
</Dialog>

{#snippet preview()}
	<div style="display: flex; flex-wrap: wrap; gap: 8px">
		{#each DEMO_PROFILES as one (one.email)}
			<Button onclick={() => (sample.who = one.email)}>{one.name ?? one.email}</Button>
		{/each}
	</div>
	<Self lab={demoLab()} bind:who={sample.who} onchange={() => undefined} />
{/snippet}

<style>
	.person {
		display: grid;
		justify-items: center;
		gap: 14px;
		padding-block: 6px 4px;
		text-align: center;
	}

	/* The dot goes on the edge of the circle, not on the corner of its box. */
	.face {
		--in: 5px;
		--ring: var(--surface-raised);
		position: relative;
		display: grid;
	}

	h2 {
		color: var(--text);
		font: var(--type-title-m);
		overflow-wrap: anywhere;
	}

	h2 + p {
		margin-block-start: 2px;
	}

	p {
		overflow-wrap: anywhere;
	}

	.you {
		margin-inline-start: 8px;
		padding: 2px 8px;
		border-radius: 8px;
		background: var(--label);
		color: var(--on-label);
		font: var(--type-label);
		vertical-align: 3px;
	}

	dl {
		padding: 4px 14px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}

	dl > div {
		display: flex;
		justify-content: space-between;
		gap: 16px;
		padding-block: 9px;
	}

	dl > div + div {
		border-block-start: 1px solid var(--border);
	}

	dt {
		flex: none;
	}

	.now {
		color: var(--success);
	}

	dd {
		color: var(--text);
		font: var(--type-ui-strong);
		text-align: end;
		overflow-wrap: anywhere;
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 4px;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 8px;
		margin-block-start: 2px;
	}
</style>
