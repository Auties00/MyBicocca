<script lang="ts" module>
	/** Which key on the server each source needs, as DEPLOY.md calls them. */
	const KEYS = {
		usage: ['the usage data', 'CLOUDFLARE_ANALYTICS_TOKEN'],
		firebase: ['Firebase', 'FIREBASE_KEY']
	} as const;
</script>

<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';
	import IconPlug from '~icons/material-symbols/power-plug-off-outline';
	import type { Source } from './source.svelte.ts';

	interface Props {
		source: Source<T>;
		from: keyof typeof KEYS;
		/** Shown once there is something to show. */
		children?: Snippet<[found: T]>;
		/** Another way to the same, while this one is closed. */
		instead?: Snippet;
	}

	/** What a source found; or that it is still looking, isn't connected or didn't answer. */
	let { source, from, children, instead }: Props = $props();

	const [name, key] = $derived(KEYS[from]);
</script>

{#if source.unconnected}
	<div class="closed">
		<IconPlug aria-hidden="true" />
		<p>
			<b>Not connected yet.</b> The server needs a key to read {name}: <code>{key}</code>. The steps
			are in <code>web/packages/lab-server/DEPLOY.md</code>.
			{@render instead?.()}
		</p>
	</div>
{:else}
	{#if source.problem}
		<p class="problem" role="alert">
			{source.found ? 'This may be out of date' : "This didn't load"}: {source.problem}.
			{@render instead?.()}
		</p>
	{/if}
	{#if source.found}
		{@render children?.(source.found)}
	{:else if !source.problem}
		<div class="ghost" aria-busy="true" aria-label="Loading"></div>
	{/if}
{/if}

<style>
	p {
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}

	b {
		color: var(--text);
		font: var(--type-ui-strong);
	}

	code {
		color: var(--text);
		font: 0.8125rem var(--font-mono);
		overflow-wrap: anywhere;
	}

	.closed {
		display: grid;
		grid-template-columns: 22px minmax(0, 1fr);
		gap: 14px;
		padding: 18px 20px;
		border-radius: var(--r-lg);
		background: var(--surface-sunken);
	}

	.closed > :global(svg) {
		inline-size: 22px;
		block-size: 22px;
		color: var(--text-muted);
	}

	.problem {
		margin-block-end: 10px;
		color: var(--danger);
	}

	.ghost {
		block-size: 180px;
		border-radius: var(--r-lg);
		background: var(--ghost, var(--surface));
		animation: wait 1.2s ease-in-out infinite alternate;
	}

	@keyframes wait {
		to {
			opacity: 0.55;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.ghost {
			animation: none;
		}
	}
</style>
