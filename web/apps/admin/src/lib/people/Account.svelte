<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { VIEWER_RIGHTS } from '@mybicocca/lab-server/rights';
	import IconLeave from '~icons/material-symbols/logout';
	import IconEdit from '~icons/material-symbols/edit-outline';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import Self from './Account.svelte';
	import { demoSite } from './demo.ts';
	import Profile from './Profile.svelte';
	import type { Site } from './site.svelte.ts';
	import TagChip from './TagChip.svelte';

	/** Who is signed in, and what their tags are. */
	let { site }: { site: Site } = $props();

	const { me, account } = $derived(site);
	const id = $props.id();

	const known = $derived(site.profiles.get(me.id));
	const name = $derived(known?.name ?? me.id);
	const picture = $derived(known?.picture ? account.pictureUrl(known.picture) : undefined);

	let menu = $state<HTMLElement>();
	let changing = $state<string | null>(null);
</script>

<button
	class="face"
	popovertarget="{id}-menu"
	aria-label="Your account, {name}"
	{@attach tooltip(() => ({ text: name, side: 'bottom' }))}
>
	<Avatar id={me.id} {name} {picture} size={34} />
</button>
<div id="{id}-menu" popover class="pops" bind:this={menu}>
	<div class="who">
		<Avatar id={me.id} {name} {picture} size={52} />
		<div>
			<h2>{name}</h2>
			{#if known?.name}<p>{me.name}</p>{/if}
		</div>
	</div>
	<div class="tags">
		{#if me.person?.admin}
			<TagChip fixed={me.person.fixed} />
		{:else}
			{#each me.tags ?? [] as tag (tag.id)}<TagChip {tag} />{:else}<p>No tags yet</p>{/each}
		{/if}
	</div>
	<Button
		variant="quiet"
		icon={IconEdit}
		onclick={() => {
			menu?.hidePopover();
			changing = me.id;
		}}
	>
		Change your profile
	</Button>
	<Button variant="quiet" icon={IconLeave} href="/cdn-cgi/access/logout" data-sveltekit-reload>
		Sign out
	</Button>
</div>
<Profile crowd={site} bind:who={changing} onchanged={() => void site.refresh()} />

{#snippet preview()}
	<div style="display: flex; gap: 300px; justify-content: end">
		{#each [demoSite(), demoSite(VIEWER_RIGHTS)] as one, i (i)}<Self site={one} />{/each}
	</div>
{/snippet}

<style>
	.face {
		display: grid;
		place-items: center;
		inline-size: 40px;
		block-size: 40px;
		border-radius: 50%;
	}

	@media (hover: hover) {
		.face:hover > :global(.avatar) {
			box-shadow: 0 0 0 2px var(--border-strong);
		}
	}

	[popover] {
		position: fixed;
		position-area: block-end span-inline-start;
		inset: auto;
		inline-size: 270px;
		margin: 8px 0 0;
		padding: 14px;
		border-radius: var(--r-md);
		background: var(--surface-raised);
		box-shadow: var(--elev-overlay);
		color: var(--text);
		font: var(--type-ui);
	}

	[popover]:popover-open {
		display: grid;
		justify-items: start;
		gap: 4px;
	}

	.who {
		display: flex;
		align-items: center;
		gap: 12px;
		min-inline-size: 0;
	}

	.who > div {
		min-inline-size: 0;
	}

	h2 {
		font: var(--type-title-s);
		overflow-wrap: anywhere;
	}

	p {
		color: var(--text-muted);
		font: var(--type-meta);
		overflow-wrap: anywhere;
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-block: 10px 8px;
	}

	[popover] > :global(.button) {
		margin-inline-start: -8px;
	}
</style>
