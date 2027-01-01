<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import Self from './Bars.svelte';

	/** Numbers of the same kind, each with a bar as long as its part of the largest. */
	let { rows }: { rows: { name: string; note?: string; value: number }[] } = $props();

	const most = $derived(Math.max(...rows.map((r) => r.value)));
</script>

<ul role="list">
	{#each rows as { name, note, value }, i (i)}
		<li>
			<span class="name">
				{name}{#if note}<span>{note}</span>{/if}
			</span>
			<b class="figures">{value.toLocaleString('en-GB')}</b>
			<i style:inline-size="{(100 * value) / most}%"></i>
		</li>
	{/each}
</ul>

{#snippet preview()}
	<div style="inline-size: 320px">
		<Self
			rows={[
				{ name: '1.1.0', note: 'Android', value: 48 },
				{ name: '1.6.1', note: 'Web app', value: 27 },
				{ name: '0.4.0', value: 2 }
			]}
		/>
	</div>
{/snippet}

<style>
	ul {
		display: grid;
		gap: 11px;
	}

	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 3px 12px;
		font: var(--type-ui);
	}

	.name {
		overflow: hidden;
		color: var(--text);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.name > span {
		margin-inline-start: 8px;
		color: var(--text-muted);
	}

	b {
		font: var(--type-ui-strong);
	}

	i {
		grid-column: 1 / -1;
		min-inline-size: 10px;
		block-size: 10px;
		border-radius: 5px;
		background: var(--accent);
		transition: inline-size var(--spatial);
	}
</style>
