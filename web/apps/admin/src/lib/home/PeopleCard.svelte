<script lang="ts" module>
	export { preview };

	const MOST = 12;
</script>

<script lang="ts">
	import type { Person, Present } from '@mybicocca/lab-server/protocol';
	import { resolve } from '$app/paths';
	import type { Crowd } from '#lib/people/crowd.ts';
	import { demoCrowd, demoMembers, demoSite } from '#lib/people/demo.ts';
	import Rolling from '#lib/ui/Rolling.svelte';
	import Ghost from '#lib/ui/Ghost.svelte';
	import Face from './HomeFace.svelte';
	import Card from '#lib/ui/Card.svelte';
	import { newcomers } from './news.ts';
	import Self from './PeopleCard.svelte';

	interface Props {
		crowd: Pick<Crowd, 'profiles' | 'account'>;
		/** Undefined while they are loaded. */
		people: readonly Person[] | undefined;
		/** Who has the Lab open; undefined for those who may not see that. */
		present?: readonly Present[];
		/** Nobody could load it, which is said somewhere else. */
		failed?: boolean;
	}

	/** Who works on all this. */
	let { crowd, people, present, failed = false }: Props = $props();

	const here = $derived(new Set(present?.filter((p) => p.kind === 'person').map((p) => p.id)));
	const fresh = $derived(newcomers(people ?? []).map((p) => p.name ?? p.email));
	const said = $derived(
		fresh.length > 2
			? `${fresh.length} are new this week`
			: fresh.length > 0
				? `${new Intl.ListFormat('en-GB').format(fresh)} ${fresh.length === 1 ? 'is' : 'are'} new`
				: present
					? here.size > 0
						? `${here.size} in the Lab now`
						: 'Nobody in the Lab now'
					: ''
	);
</script>

<Card
	look="people"
	title="People"
	note={people && people.length.toLocaleString('en-GB')}
	page="/(site)/people"
>
	{#if people}
		<div class="faces">
			{#each people.slice(0, MOST) as p (p.email)}
				<Face
					{crowd}
					login={p.email}
					name={p.name ?? p.email}
					here={here.has(p.email)}
					page="/(site)/people"
				/>
			{/each}
			{#if people.length > MOST}<span class="more figures">+{people.length - MOST}</span>{/if}
		</div>
		<footer>
			<span class="said"><Rolling text={said} /></span>
			<a href={resolve('/(site)/permissions')}>What tags allow</a>
		</footer>
	{:else if !failed}
		<Ghost label="Loading the people" height={80} plain />
	{/if}
</Card>

{#snippet preview()}
	{@const old = demoMembers().map((p) => ({ ...p, cameAtMs: null }))}
	<div style="display: grid; gap: 16px; inline-size: 340px">
		<Self crowd={demoCrowd()} people={demoMembers()} present={demoSite().present} />
		<Self crowd={demoCrowd()} people={old} present={demoSite().present} />
		<Self crowd={demoCrowd()} people={undefined} />
	</div>
{/snippet}

<style>
	.faces {
		--ring: #1f0f14;
		display: flex;
		flex: 1;
		flex-wrap: wrap;
		align-content: center;
		align-items: center;
		gap: 7px;
	}

	.more {
		margin-inline-start: 4px;
	}

	footer {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		padding-block-start: 12px;
		border-block-start: 1px solid color-mix(in srgb, var(--text) 10%, transparent);
	}

	.said {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Above the link of the card, as it opens another page. */
	a {
		position: relative;
		z-index: 2;
		flex: none;
		color: var(--accent-text);
		font-weight: 500;
		text-decoration: none;
	}

	a:hover {
		text-decoration: underline;
		text-underline-offset: 3px;
	}
</style>
