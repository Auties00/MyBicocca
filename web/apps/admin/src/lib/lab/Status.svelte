<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Component } from 'svelte';
	import type { SvelteHTMLElements } from 'svelte/elements';
	import IconBusy from '~icons/material-symbols/cloud-upload';
	import IconSaved from '~icons/material-symbols/cloud-done';
	import IconOffline from '~icons/material-symbols/cloud-off';
	import IconEye from '~icons/material-symbols/visibility';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { demoLab } from './demo.ts';
	import type { Lab } from './lab.ts';
	import Self from './Status.svelte';

	let { lab }: { lab: Lab } = $props();

	const { venue, readonly } = $derived(lab);

	interface State {
		look: 'good' | 'busy' | 'bad';
		icon: Component<SvelteHTMLElements['svg']>;
		text: string;
		more: string;
	}

	const state = $derived.by((): State => {
		const n = venue.waiting;
		const changes = n === 1 ? '1 change' : `${n} changes`;
		if (venue.link === 'signed-out')
			return {
				look: 'bad',
				icon: IconOffline,
				text: 'Signed out',
				more: 'Reload the page to sign in again.'
			};
		if (venue.link === 'barred')
			return {
				look: 'bad',
				icon: IconOffline,
				text: 'No access',
				more: "Your tags don't let you see the map."
			};
		if (venue.link === 'offline')
			return {
				look: 'bad',
				icon: IconOffline,
				text: n > 0 ? `Offline, ${changes} waiting` : 'Offline',
				more:
					n > 0
						? 'Keep this tab open: your changes are sent once the server answers again.'
						: 'Trying to reach the server again.'
			};
		if (venue.link === 'loading')
			return { look: 'busy', icon: IconBusy, text: 'Loading', more: 'Getting the building.' };
		if (n > 0)
			return { look: 'busy', icon: IconBusy, text: 'Saving', more: `${changes} on the way.` };
		if (readonly)
			return {
				look: 'good',
				icon: IconEye,
				text: 'View only',
				more: 'You can look at the map but not change it. Whoever manages people here can allow it.'
			};
		return {
			look: 'good',
			icon: IconSaved,
			text: 'Saved',
			more: 'Everyone else sees your changes.'
		};
	});
</script>

<span
	class={['status', state.look]}
	role="status"
	{@attach tooltip(() => ({ text: state.more, side: 'bottom' }))}
>
	<state.icon aria-hidden="true" />
	<span class="text">{state.text}</span><span class="sr-only">. {state.more}</span>
</span>

{#snippet preview()}
	<div style="display: flex; gap: 32px">
		<Self lab={demoLab()} />
		<Self lab={demoLab([], { readonly: true })} />
	</div>
{/snippet}

<style>
	.status {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 7px;
		min-block-size: 32px;
		color: var(--text-muted);
		font: var(--type-ui-strong);
		white-space: nowrap;
	}

	.status :global(svg) {
		inline-size: 20px;
		block-size: 20px;
	}

	.good :global(svg) {
		color: var(--success);
	}

	.busy :global(svg) {
		color: var(--warning);
	}

	.bad {
		color: var(--danger);
	}

	/* Next to the logo there is only room for bad news. */
	@media (max-width: 480px) {
		.status:not(.bad) > .text {
			position: absolute;
			inset-inline-end: 0;
			clip-path: inset(50%);
		}
	}
</style>
