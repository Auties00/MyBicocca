<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Recording } from '@mybicocca/lab-server/protocol';
	import IconDownload from '~icons/ph/download-simple';
	import IconTrash from '~icons/ph/trash';
	import Button from '#lib/ui/Button.svelte';
	import { ApiError } from './api.ts';
	import { demoLab } from './demo.ts';
	import type { Lab } from './lab.ts';
	import Self from './Recordings.svelte';
	import { fullDate } from './when.ts';

	let { lab }: { lab: Lab } = $props();

	const { api, venue, readonly } = $derived(lab);

	let recordings = $state.raw<Recording[]>();
	let problem = $state<string>();
	/** The one whose deletion is waiting for a second click. */
	let deleting = $state<string | null>(null);

	async function load() {
		try {
			recordings = await api.recordings();
			problem = undefined;
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			problem = e.message;
		}
	}

	$effect(() => {
		void venue.recordings;
		void load();
	});

	const startOf = (r: Recording) => {
		const start = r.clock.wall_ms;
		return typeof start === 'number' ? start : r.uploadedAtMs;
	};

	const newestFirst = $derived(recordings?.toSorted((a, b) => startOf(b) - startOf(a)));
	const total = $derived(recordings?.reduce((sum, r) => sum + r.size, 0) ?? 0);

	const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

	async function remove(id: string) {
		deleting = null;
		try {
			await api.removeRecording(id);
			await load();
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			problem = `The recording wasn't deleted: ${e.message}`;
		}
	}
</script>

<div class="page">
	<h2>Recordings</h2>
	{#if problem}
		<p class="problem" role="alert">
			{problem}. <Button variant="quiet" onclick={load}>Try again</Button>
		</p>
	{/if}
	{#if newestFirst?.length}
		<p>{newestFirst.length} recordings, {megabytes(total)} in all</p>
		<div class="scroll">
			<table>
				<thead>
					<tr>
						<th scope="col">Name</th>
						<th scope="col">Recorded</th>
						<th scope="col">Phone</th>
						<th scope="col" class="number">Size</th>
						<th scope="col">Uploaded by</th>
						<th scope="col"><span class="sr-only">Actions</span></th>
					</tr>
				</thead>
				<tbody>
					{#each newestFirst as r (r.id)}
						<tr>
							<th scope="row">{r.name}</th>
							<td>{fullDate(startOf(r))}</td>
							<td>{typeof r.phone.model === 'string' ? r.phone.model : 'Unknown'}</td>
							<td class="number">{megabytes(r.size)}</td>
							<td>{r.uploadedBy}</td>
							<td>
								{#if !readonly}
									<div class="actions">
										{#if deleting === r.id}
											<Button variant="danger" onclick={() => remove(r.id)}>Delete for good</Button>
											<Button variant="quiet" onclick={() => (deleting = null)}>Keep it</Button>
										{:else}
											<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- a file on the server, not a page -->
											<a href={api.recordingUrl(r.id)} download="{r.name}.zip">
												<IconDownload aria-hidden="true" />Download
											</a>
											<Button
												variant="quiet"
												icon={IconTrash}
												label="Delete {r.name}"
												onclick={() => (deleting = r.id)}
											/>
										{/if}
									</div>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else if newestFirst}
		<p>
			None yet. Paired phones upload the walks they record in {lab.building} by themselves, once they
			are on Wi-Fi.
		</p>
	{:else if !problem}
		<p>Loading the recordings…</p>
	{/if}
</div>

{#snippet preview()}
	<Self lab={demoLab()} />
{/snippet}

<style>
	.page {
		display: grid;
		gap: 12px;
		max-inline-size: 1100px;
		margin-inline: auto;
	}

	p {
		max-inline-size: 65ch;
		color: var(--text-muted);
		font: var(--type-ui);
	}

	.problem {
		color: var(--danger);
	}

	.scroll {
		/* Keeps the hidden labels inside, or they widen the page. */
		position: relative;
		overflow-x: auto;
	}

	table {
		inline-size: 100%;
		font: var(--type-ui);
		white-space: nowrap;
	}

	th,
	td {
		padding: 8px 16px 8px 0;
		border-block-end: 1px solid var(--hairline);
		text-align: start;
	}

	thead th {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	tbody th {
		font: var(--type-ui-strong);
		min-inline-size: 28ch;
		white-space: normal;
	}

	.number {
		font-variant-numeric: tabular-nums;
		text-align: end;
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		align-items: center;
		gap: 4px;
	}

	a {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-block-size: 32px;
		padding-inline: 12px;
		border-radius: var(--r-xs);
		color: var(--text);
		font: var(--type-ui-strong);
		text-decoration: none;
	}

	a:hover {
		background: var(--state-hover);
	}

	a :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}
</style>
