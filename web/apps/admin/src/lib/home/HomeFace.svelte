<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { resolve } from '$app/paths';
	import { nameIn, type Crowd } from '#lib/people/crowd.ts';
	import { demoCrowd } from '#lib/people/demo.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Online from '#lib/ui/Online.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import Self from './HomeFace.svelte';

	interface Props {
		crowd: Pick<Crowd, 'profiles' | 'account'>;
		/** One of a person's emails, or a device's id or name. */
		login: string;
		/** What to call someone without a profile. */
		name?: string;
		device?: boolean;
		size?: number;
		/** They have the Lab open. */
		here?: boolean;
		/** A phone or computer that is connected, if that isn't shown with a dot. */
		connected?: boolean;
		/** Their name stands next to it. */
		named?: boolean;
		/** What the card opens, as a click on a face wouldn't reach it. */
		page?: '/lab' | '/(site)/people';
	}

	/** Someone's picture. It stays above a card's link, so that its tooltip can show. */
	let {
		crowd,
		login,
		name,
		device = false,
		size = 32,
		here,
		connected,
		named,
		page
	}: Props = $props();

	const person = $derived(crowd.profiles.get(login));
	const called = $derived(person ? nameIn(crowd.profiles, login) : (name ?? login));
</script>

<svelte:element
	this={page ? 'a' : 'span'}
	href={page && resolve(page)}
	tabindex={page ? -1 : undefined}
	class={['face', { named }]}
	{@attach tooltip(() =>
		named ? undefined : { text: here ? `${called}, in the Lab now` : called }
	)}
>
	<Avatar
		id={person?.email ?? login}
		name={called}
		{device}
		connected={connected ?? here}
		picture={person?.picture ? crowd.account.pictureUrl(person.picture) : undefined}
		{size}
	/>
	{#if here}<Online size={Math.round(size * 0.3)} />{/if}
	{#if !named}<span class="sr-only">{called}</span>{/if}
</svelte:element>

{#snippet preview()}
	<div style="display: flex; gap: 8px">
		<Self crowd={demoCrowd()} login="ada@example.org" here />
		<Self crowd={demoCrowd()} login="editor@example.org" />
		<Self crowd={demoCrowd()} login="a" name="Phone A" device />
	</div>
{/snippet}

<style>
	.face {
		position: relative;
		z-index: 2;
		display: grid;
		flex: none;
		border-radius: 50%;
		box-shadow: 0 0 0 2px var(--ring, transparent);
	}

	/* A phone isn't round, so its ring goes around its own shape. */
	.face:has(> :global(.device)) {
		--shape-ring: var(--ring, transparent);
		box-shadow: none;
	}

	.named {
		z-index: auto;
	}
</style>
