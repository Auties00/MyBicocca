<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import { demoLab } from './demo.ts';
	import type { Lab } from './lab.ts';
	import Self from './Status.svelte';

	let { lab }: { lab: Lab } = $props();

	const { venue, readonly, me } = $derived(lab);
	const others = $derived(
		venue.people.filter((p) => p.id !== me.id).map((p) => venue.nameOf(p.name))
	);

	const shown = $derived.by(() => {
		const n = venue.waiting;
		const changes = n === 1 ? '1 change' : `${n} changes`;
		if (venue.link === 'signed-out') return ['bad', 'Signed out. Reload to sign in again'];
		if (venue.link === 'offline')
			return ['bad', n > 0 ? `Offline, ${changes} waiting` : 'Offline, trying again'];
		if (venue.link === 'loading') return ['busy', 'Loading'];
		if (n > 0) return ['busy', 'Saving'];
		return ['good', readonly ? 'Up to date, you can look but not edit' : 'Saved'];
	});
</script>

<div class="status">
	{#if others.length > 0}
		<span class="people" title={others.join('\n')}>
			{others.length === 1 ? `${others[0]} is here too` : `${others.length} others are here`}
		</span>
	{/if}
	<span class={['link', shown[0]]} role="status"><span class="dot"></span>{shown[1]}</span>
</div>

{#snippet preview()}
	<Self lab={demoLab()} />
	<Self lab={demoLab([], { readonly: true })} />
{/snippet}

<style>
	.status {
		display: flex;
		align-items: center;
		gap: 16px;
		min-inline-size: 0;
		color: var(--text-muted);
		font: var(--type-meta);
		white-space: nowrap;
	}

	.people {
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.link {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.dot {
		inline-size: 8px;
		block-size: 8px;
		border-radius: 50%;
		background: var(--success-solid);
	}

	.busy .dot {
		background: var(--warning-graphic);
	}

	.bad {
		color: var(--danger);
	}

	.bad .dot {
		background: var(--danger-solid);
	}
</style>
