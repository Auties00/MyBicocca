<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Announced, Usage } from '@mybicocca/lab-server/protocol';
	import IconShown from '~icons/material-symbols/campaign';
	import IconSilent from '~icons/material-symbols/campaign-outline';
	import { resolve } from '$app/paths';
	import { live, shownTo } from '#lib/announcements/audiences.ts';
	import { DEMO_AIMED, DEMO_ANNOUNCED, demoInsights } from '#lib/app/demo.ts';
	import type { Source } from '#lib/app/source.svelte.ts';
	import { count } from '#lib/app/words.ts';
	import ShapeBadge from '#lib/ui/ShapeBadge.svelte';
	import Frame from '#lib/ui/Frame.svelte';
	import Go from '#lib/ui/Go.svelte';
	import Self from './MessageCard.svelte';

	interface Props {
		announced: Source<Announced>;
		/** To tell how many use the version that an announcement is for. */
		versions?: Usage['versions'];
		/** This person may write one. */
		writes: boolean;
	}

	/** What the apps show to people now. */
	let { announced, versions = [], writes }: Props = $props();

	const messages = $derived(announced.found && live(announced.found));
	const first = $derived(messages?.at(0));
	const on = $derived(versions.find((v) => v.platform === 'android' && v.app === first?.to));
	const detail = $derived.by(() => {
		if (announced.unconnected) return 'Firebase, which shows them, is not connected yet';
		if (!messages) return announced.problem ? `They can't be shown: ${announced.problem}` : ' ';
		if (!first)
			return writes
				? 'Write one for the Android or the web app'
				: 'The apps show nothing to anyone now';
		const more = messages.length - 1;
		return (
			shownTo(first) +
			(on ? ` (${count(on.installs, 'install')})` : '') +
			(more > 0 ? `, and ${more} more for some phones` : '')
		);
	});
</script>

<Frame look={first ? 'message' : 'silent'} opens aria-label="Announcements">
	<div class={['message', { shown: first }]}>
		<ShapeBadge shape="sunny" size={44} icon={first ? IconShown : IconSilent} />
		<div class="text">
			<h2>
				<a class="whole" href={resolve('/(site)/app/announcements')}>
					{first
						? first.announcement!.title
						: messages
							? 'No announcement is shown'
							: 'Announcements'}
				</a>
			</h2>
			<p class="figures">{detail}</p>
		</div>
		{#if writes && messages}
			<span class="action" aria-hidden="true">{first ? 'Edit' : 'Write'}</span>
		{:else}
			<Go />
		{/if}
	</div>
</Frame>

{#snippet preview()}
	{@const versionsOf = [{ platform: 'android' as const, app: '1.2.0-nightly.7', installs: 3 }]}
	<div style="display: grid; gap: 16px; max-inline-size: 680px">
		{#each [[DEMO_AIMED, undefined, true], [DEMO_ANNOUNCED, undefined, false], [undefined, 'empty', true], [undefined, 'closed', true], [undefined, 'broken', false]] as const as [some, state, may], i (i)}
			{@const source = demoInsights(state, { announced: some }).announced}
			<div {@attach () => void source.look()}>
				<Self announced={source} versions={versionsOf} writes={may} />
			</div>
		{/each}
	</div>
{/snippet}

<style>
	.message {
		--shape: var(--surface-raised);
		--ink: var(--text-muted);
		--icon: 22px;
		display: flex;
		align-items: center;
		gap: 14px;
		margin-block: -6px;
	}

	.shown {
		--shape: var(--container);
		--ring: var(--accent-text);
		--ink: var(--on-container);
		color: var(--app-secondary);
	}

	.text {
		flex: 1;
		min-inline-size: 0;
	}

	h2,
	p {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	h2 {
		font: 700 0.875rem / 1.43 var(--font-ui);
	}

	.shown .whole {
		color: var(--on-container);
	}

	.action {
		padding: 7px 14px;
		border-radius: 12px;
		background: var(--surface-raised);
		color: var(--on-container);
		font: var(--type-ui-strong);
		transition: background-color 160ms;
	}

	.shown .action {
		background: var(--on-container);
		color: #491020;
	}

	@media (hover: hover) {
		:global(.opens:hover) .action {
			background: var(--container);
		}

		:global(.opens:hover) .shown .action {
			background: #ffffff;
		}
	}

	@media (max-width: 760px) {
		h2,
		p {
			white-space: normal;
			text-wrap: pretty;
		}
	}
</style>
