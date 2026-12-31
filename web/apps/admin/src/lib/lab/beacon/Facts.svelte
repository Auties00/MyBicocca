<script lang="ts" module>
	export { preview };

	export interface Fact {
		name: string;
		value: string;
		/** An ID or another code, which can be copied. */
		code?: boolean;
	}
</script>

<script lang="ts">
	import IconCheck from '~icons/material-symbols/check';
	import IconCopy from '~icons/material-symbols/content-copy-outline';
	import Button from '#lib/ui/Button.svelte';
	import Self from './Facts.svelte';

	let { facts }: { facts: readonly Fact[] } = $props();

	let copied = $state<string>();

	async function copy({ name, value }: Fact) {
		try {
			await navigator.clipboard.writeText(value);
			copied = name;
			setTimeout(() => (copied = undefined), 1800);
		} catch {
			copied = undefined;
		}
	}
</script>

<dl>
	{#each facts as fact (fact.name)}
		<div>
			<dt>{fact.name}</dt>
			<dd class={{ code: fact.code }}>{fact.value}</dd>
			{#if fact.code}
				<Button
					variant="quiet"
					icon={copied === fact.name ? IconCheck : IconCopy}
					label={copied === fact.name ? 'Copied' : `Copy the ${fact.name}`}
					onclick={() => copy(fact)}
				/>
			{/if}
		</div>
	{/each}
</dl>

{#snippet preview()}
	{@const some = [
		{ name: 'Namespace', value: '00000000000000000000', code: true },
		{ name: 'Temperature', value: '21 °C' }
	]}
	<div style="inline-size: 328px"><Self facts={some} /></div>
{/snippet}

<style>
	dl {
		padding-inline: 14px;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}

	div {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		column-gap: 8px;
		padding-block: 9px;
	}

	div + div {
		border-block-start: 1px solid var(--hairline);
	}

	dt {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	dd {
		grid-column: 1;
		margin: 0;
		font: var(--type-ui-strong);
		overflow-wrap: anywhere;
	}

	.code {
		font: 600 0.8125rem / 1.45 var(--font-mono);
	}

	div > :global(button) {
		grid-area: 1 / 2 / span 2;
		margin-inline-end: -8px;
	}
</style>
