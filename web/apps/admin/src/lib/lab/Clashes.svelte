<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import Button from '#lib/ui/Button.svelte';
	import Disclosure from '#lib/ui/Disclosure.svelte';
	import Self from './Clashes.svelte';
	import { demoLab } from './demo.ts';
	import { KIND_NAMES } from './editor.svelte.ts';
	import { fieldName, valueText } from './fields.ts';
	import { titleOf } from './items.ts';
	import type { Lab } from './lab.ts';
	import { when } from '#lib/when.ts';

	let { lab }: { lab: Lab } = $props();

	const { venue, editor, readonly } = $derived(lab);
</script>

{#if venue.clashes.length > 0}
	<div class="clashes">
		<Disclosure
			title={venue.clashes.length === 1
				? 'Two people changed the same thing'
				: `Two people changed the same thing ${venue.clashes.length} times`}
		>
			<ul role="list">
				{#each venue.clashes as clash (clash.n)}
					{@const key = `${clash.kind} ${clash.id}`}
					{@const item = venue.find(key)}
					<li>
						<p class="about">
							{#if item}
								<button class="link" onclick={() => editor.show(key)}>{titleOf(item)}</button>
							{:else}A deleted {KIND_NAMES[clash.kind][0]}{/if}{#if clash.field}, {fieldName(
									clash.kind,
									clash.field,
									venue
								).toLowerCase()}{/if}
							<span class="muted">{when(clash.atMs)}</span>
						</p>
						{#if clash.field}
							<p>
								Now: {valueText(clash.field, clash.keptValue, venue)}
								<span class="muted">({venue.nameOf(clash.keptBy)})</span>
							</p>
							<p>
								Replaced: {valueText(clash.field, clash.lostValue, venue)}
								<span class="muted">({venue.nameOf(clash.lostBy)})</span>
							</p>
						{:else}
							<p>
								{clash.lostValue === null
									? `${venue.nameOf(clash.lostBy)} deleted it, ${venue.nameOf(clash.keptBy)} changed it meanwhile, so it is back.`
									: `${venue.nameOf(clash.keptBy)} deleted it while ${venue.nameOf(clash.lostBy)} was changing it.`}
							</p>
						{/if}
						{#if !readonly}
							<div class="actions">
								<Button onclick={() => venue.settle(clash, false)}>Keep it as it is</Button>
								<Button variant="quiet" onclick={() => venue.settle(clash, true)}>
									{clash.field
										? 'Use the replaced one'
										: clash.lostValue === null
											? 'Delete it'
											: 'Bring it back'}
								</Button>
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		</Disclosure>
	</div>
{/if}

{#snippet preview()}
	<div style="inline-size: 340px"><Self lab={demoLab()} /></div>
{/snippet}

<style>
	.clashes {
		margin: 14px 14px 0;
		padding-inline: 14px;
		border-radius: var(--r-sm);
		background: var(--warning-container);
		color: var(--on-warning-container);
		font: var(--type-ui);
	}

	.clashes :global(h3) {
		font: var(--type-ui-strong);
	}

	ul {
		display: grid;
		gap: 12px;
		max-block-size: 40dvh;
		overflow-y: auto;
		padding-block: 4px 14px;
	}

	li {
		display: grid;
		gap: 4px;
		overflow-wrap: anywhere;
	}

	.about {
		font: var(--type-ui-strong);
	}

	.muted {
		font: var(--type-meta);
		opacity: 0.85;
	}

	.actions {
		display: flex;
		gap: 4px;
	}

	.link {
		text-decoration: underline;
		text-underline-offset: 2px;
	}
</style>
