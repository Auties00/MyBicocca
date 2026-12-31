<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { PullPage, PullPart } from '@mybicocca/lab-server/protocol';
	import Self from './Checks.svelte';
	import { DEMO_PAGE, DEMO_RUNS } from './demo.ts';
	import type { Run } from './github.ts';
	import StateIcon from './StateIcon.svelte';
	import { partInWords, STATE_NAMES } from './words.ts';

	interface Props {
		runs: readonly Run[];
		page: PullPage | undefined;
	}

	/** What each workflow did, and what its results say went wrong. */
	let { runs, page }: Props = $props();

	const tells = (part: PullPart, run: Run) =>
		part.state !== 'skipped' && (part.name !== run.name || part.causes.length > 0);
	/** A run that was started again has only its old results until it is done. */
	const partsOf = (run: Run): PullPart[] =>
		run.state === 'running'
			? []
			: (page?.parts.filter((p) => p.run === run.url && tells(p, run)) ?? []);
	const devicesOf = (run: Run) =>
		run.state !== 'running' && page?.devices?.run === run.url ? page.devices : null;
	const missing = $derived(
		page
			? ([
					['Android', page.missing.android],
					['Web', page.missing.web]
				] as const)
			: []
	);
</script>

{#snippet found(what: string, count: number, one: string, many: string, where?: string)}
	<li>
		<span class="what">{what}</span>
		<span class="count figures">{count} {count === 1 ? one : many}</span>
		{#if where}<span class="where">{where}</span>{/if}
	</li>
{/snippet}

<ul role="list" class="runs">
	{#each runs as run (run.url)}
		{@const parts = partsOf(run)}
		{@const devices = devicesOf(run)}
		<li>
			<StateIcon state={run.state} size={18} silent />
			<div class="run">
				<a href={run.url} target="_blank" rel="external noreferrer">{run.name}</a>
				<span class="how">{STATE_NAMES[run.state]}</span>
			</div>
			{#if parts.length > 0 || devices}
				<ul role="list" class="parts">
					{#each parts as part (part.name)}
						<li class={part.state}>
							<div>
								<span>{part.name}</span>
								<span class="how figures">{partInWords(part)}</span>
							</div>
							{#if part.causes.length > 0}
								<ul role="list" class="causes">
									{#each part.causes as c, i (i)}
										{@render found(c.cause, c.count, 'test', 'tests', c.test)}
									{/each}
								</ul>
							{/if}
						</li>
					{/each}
					{#if devices}
						<li class={{ failed: devices.failed > 0 }}>
							<div>
								<span>Devices</span>
								<span class="how figures">
									{devices.passed} of {devices.all} passed{devices.failed > 0
										? `, ${devices.failed} failed`
										: ''}
								</span>
							</div>
							{#if devices.problems.length > 0}
								<ul role="list" class="causes">
									{#each devices.problems as p, i (i)}
										{@render found(p.title, p.devices, 'device', 'devices')}
									{/each}
									{#if devices.more > 0}<li class="where">and {devices.more} more</li>{/if}
								</ul>
							{/if}
						</li>
					{/if}
				</ul>
			{/if}
		</li>
	{:else}
		<li class="none">No checks ran for its newest commit.</li>
	{/each}
</ul>
{#each missing as [app, screens] (app)}
	{#if screens.length > 0}
		<p>
			<strong>{app} screenshots missing:</strong>
			{screens.join(', ')}. “Update Screenshots” takes them once it is no longer a draft.
		</p>
	{/if}
{/each}

{#snippet preview()}
	<div style="max-inline-size: 760px; padding: 16px; background: var(--surface)">
		<Self runs={DEMO_RUNS} page={DEMO_PAGE} />
	</div>
{/snippet}

<style>
	ul {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		font: var(--type-ui);
	}

	.runs {
		gap: 12px;
	}

	.runs > li {
		display: grid;
		grid-template-columns: 18px minmax(0, 1fr);
		gap: 6px 10px;
	}

	.run,
	.parts > li > div {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 12px;
	}

	a {
		color: var(--text);
		font: var(--type-ui-strong);
		text-decoration-color: var(--border-strong);
		text-underline-offset: 3px;
	}

	a:hover {
		text-decoration-color: currentcolor;
	}

	.how,
	.where,
	.none,
	p {
		color: var(--text-muted);
	}

	.runs > .none {
		display: block;
	}

	.parts {
		grid-column: 2;
		gap: 4px;
	}

	.parts > .failed > div > .how {
		color: var(--danger);
	}

	.causes {
		gap: 8px;
		margin-block: 6px 8px;
		padding: 10px 14px;
		border-radius: var(--r-sm);
		background: var(--surface-sunken);
	}

	.causes > li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 0 16px;
	}

	.what {
		overflow-wrap: anywhere;
	}

	.count,
	.where {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.where {
		grid-column: 1;
		overflow-wrap: anywhere;
	}

	p {
		max-inline-size: 70ch;
		margin-block-start: 14px;
		font: var(--type-ui);
		overflow-wrap: anywhere;
	}

	strong {
		color: var(--text);
		font: var(--type-ui-strong);
	}
</style>
