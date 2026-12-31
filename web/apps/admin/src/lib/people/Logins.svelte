<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Known, Person, Rights, Tag } from '@mybicocca/lab-server/protocol';
	import { between, covers, NO_RIGHTS, VIEWER_RIGHTS } from '@mybicocca/lab-server/rights';
	import { tick } from 'svelte';
	import IconLink from '~icons/material-symbols/link';
	import IconUnlink from '~icons/material-symbols/link-off';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import Fold from '#lib/ui/Fold.svelte';
	import { still } from '#lib/ui/still.ts';
	import { ApiError } from '#lib/api.ts';
	import { tagsOf, type Crowd } from './crowd.ts';
	import { DEMO_PROFILES, demoCrowd } from './demo.ts';
	import Self from './Logins.svelte';
	import TagChip from './TagChip.svelte';

	interface Props {
		crowd: Crowd;
		person: Known;
		/** Told of a login that was linked or unlinked. */
		onchanged?: () => void;
	}

	let { crowd, person, onchanged }: Props = $props();

	const { me, account } = $derived(crowd);
	const manages = $derived(crowd.may('people', 'edit'));
	const id = $props.id();

	let picking = $state(false);
	let picker = $state<HTMLElement>();
	let people = $state.raw<Person[]>();
	let tags = $state.raw<Tag[]>([]);
	let problem = $state<string>();
	let linking = $state(false);
	let unlinking = $state(false);

	/** What the questions are about, kept while their dialogs fade. */
	let asked = $state.raw<{ who: Person; to: Person }>();
	let leaving = $state('');

	const others = $derived(people?.filter((p) => p.email !== person.email));
	const called = (p: Known) => p.name ?? p.email;

	$effect(() => {
		// Another person's dialog, or a change to this one.
		void person;
		picking = false;
	});

	async function choose() {
		picking = !picking;
		if (!picking) return;
		people = problem = undefined;
		try {
			[people, tags] = await Promise.all([account.people(), account.tags()]);
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			problem = `The others didn't load: ${e.message}.`;
		}
	}

	function ask(who: Person): void {
		const to = people!.find((p) => p.email === person.email);
		if (!to) return;
		asked = { who, to };
		linking = true;
	}

	const same = (a: Rights, b: Rights) => covers(NO_RIGHTS, between(a, b));

	/** Why the server wouldn't let this person link those two, if so. */
	function barredFrom(who: Person): string | null {
		const to = people!.find((p) => p.email === person.email);
		if (!to || me.person?.admin) return null;
		if (who.admin || to.admin) return 'Only an admin can link an admin';
		return covers(me.rights, between(who.rights, to.rights))
			? null
			: 'It would give more than you may do yourself';
	}

	let done = false;

	async function link(email: string, to: string | null) {
		await account.link(email, to);
		picking = false;
		done = true;
		onchanged?.();
	}

	/** The button that opened the question goes once it is done, and the keyboard's place with it. */
	async function settle() {
		if (!done) return;
		done = false;
		await tick();
		document.getElementById(`${id}-add`)?.focus();
	}
</script>

<section aria-labelledby="{id}-title">
	<h3 id="{id}-title">{person.email === me.id ? 'You sign in with' : 'Signs in with'}</h3>
	<ul role="list">
		{#each person.logins as login (login)}
			<li>
				<p>
					{login}
					{#if person.logins.length > 1}
						{#if login === person.email}<small>Shown to the others</small>{/if}
						{#if login === me.name}<small>In use now</small>{/if}
					{/if}
				</p>
				{#if manages && login !== person.email}
					<Button
						variant="quiet"
						icon={IconUnlink}
						label="Unlink {login}"
						onclick={() => {
							leaving = login;
							unlinking = true;
						}}
					/>
				{/if}
			</li>
		{/each}
	</ul>
	{#if manages}
		<div class="add">
			<Button
				id="{id}-add"
				variant="quiet"
				icon={IconLink}
				aria-expanded={picking}
				aria-controls="{id}-others"
				onclick={choose}
			>
				Link another login
			</Button>
		</div>
	{/if}
	<Fold
		open={picking}
		id="{id}-others"
		onopened={() =>
			picker?.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' })}
	>
		<div class="others" bind:this={picker}>
			{#if problem}
				<p class="problem" role="alert">{problem}</p>
			{:else if !others}
				<p>Loading…</p>
			{:else if others.length > 0}
				<ul role="list" aria-label="Whose login to link">
					{#each others as other (other.email)}
						{@const barred = barredFrom(other)}
						<li>
							<button type="button" disabled={barred !== null} onclick={() => ask(other)}>
								<Avatar
									id={other.email}
									name={called(other)}
									picture={other.picture ? account.pictureUrl(other.picture) : undefined}
								/>
								<span>
									<b>{called(other)}</b>
									{#if barred}
										<small>{barred}</small>
									{:else if other.name}
										<small>{other.logins.join(', ')}</small>
									{/if}
								</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
			{#if others}
				<p>
					{others.length > 0 ? 'Not in the list?' : 'Nobody else has signed in yet.'} A login shows up
					here once someone has signed in with it.
				</p>
			{/if}
		</div>
	</Fold>
</section>

<Confirm
	bind:open={
		() => linking,
		(open) => {
			linking = open;
			if (!open) void settle();
		}
	}
	title={asked ? `Link ${asked.who.email} to ${called(asked.to)}?` : ''}
	action="Link"
	onconfirm={() => link(asked!.who.email, asked!.to.email)}
>
	{#if asked}
		{@const { who, to } = asked}
		<p>
			Only do this if both are the same person. With either login they are then
			{to.name ?? who.name ?? to.email}, and what they did before shows under that name too.
		</p>
		{#if who.admin || to.admin}
			<p>One of them is an admin, so both may then always do everything.</p>
		{:else if !same(who.rights, to.rights)}
			{@const theirs = tagsOf([...who.tags, ...to.tags], tags)}
			<p>They then have the tags of both, whichever login they use:</p>
			<p class="tags">
				{#each theirs as tag (tag.id)}<TagChip {tag} />{/each}
			</p>
		{/if}
	{/if}
</Confirm>
<Confirm
	bind:open={
		() => unlinking,
		(open) => {
			unlinking = open;
			if (!open) void settle();
		}
	}
	title="Unlink {leaving}?"
	action="Unlink"
	onconfirm={() => link(leaving, null)}
>
	<p>
		It becomes a person of its own again, with its old name and picture. Each gets back the tags it
		had before, or keeps those it was given while linked. The same goes for being an admin.
	</p>
</Confirm>

{#snippet preview()}
	{@const views = [demoCrowd(), demoCrowd(VIEWER_RIGHTS)]}
	{#each views as one, i (i)}
		<div style="display: flex; flex-wrap: wrap; gap: 32px">
			{#each DEMO_PROFILES.slice(0, 2) as known (known.email)}
				<div style="inline-size: 380px"><Self crowd={one} person={known} /></div>
			{/each}
		</div>
	{/each}
{/snippet}

<style>
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}

	h3 {
		padding-inline: 2px;
		font: var(--type-meta);
	}

	section > ul > li {
		display: flex;
		align-items: center;
		gap: 8px;
		min-block-size: 36px;
		padding-inline-start: 2px;
	}

	section > ul p {
		flex: 1;
		min-inline-size: 0;
		color: var(--text);
		overflow-wrap: anywhere;
	}

	small {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	section > ul small {
		margin-inline-start: 8px;
		white-space: nowrap;
	}

	.add {
		margin-inline-start: -12px;
	}

	.others {
		display: grid;
		gap: 8px;
		margin-block-start: 6px;
		padding: 6px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}

	.others > p {
		padding: 4px 8px;
		font: var(--type-meta);
	}

	.others ul {
		max-block-size: 220px;
		overflow-y: auto;
	}

	.others button {
		display: flex;
		align-items: center;
		gap: 12px;
		inline-size: 100%;
		min-block-size: 48px;
		padding: 6px 8px;
		border-radius: var(--r-sm);
		text-align: start;
	}

	.others button:focus-visible {
		outline-offset: -2px;
	}

	@media (hover: hover) {
		.others button:hover {
			background: var(--surface-hover);
		}
	}

	.others span:last-child {
		display: grid;
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	b {
		color: var(--text);
		font-weight: 500;
	}

	.others > .problem {
		color: var(--danger);
	}
</style>
