<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Recording } from '@mybicocca/lab-server/protocol';
	import IconDown from '~icons/ph/caret-down-bold';
	import IconDownload from '~icons/ph/download-simple-bold';
	import IconSearch from '~icons/ph/magnifying-glass-bold';
	import IconTrash from '~icons/ph/trash-fill';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import Input from '#lib/ui/Input.svelte';
	import { ApiError } from './api.ts';
	import { demoLab, demoRecordings } from './demo.ts';
	import type { Lab } from './lab.ts';
	import {
		detailsOf,
		found,
		lasting,
		megabytes,
		notesOf,
		phoneOf,
		sizeOf,
		startOf,
		testOf,
		visitsOf
	} from './recordings.ts';
	import Self from './Recordings.svelte';
	import { clockTime, fullDate } from './when.ts';

	let { lab }: { lab: Lab } = $props();

	const { api, venue, readonly } = $derived(lab);
	const id = $props.id();

	let recordings = $state.raw<Recording[]>();
	let problem = $state<string>();
	let query = $state('');
	let phone = $state<string | null>(null);
	let unfolded = $state<string | null>(null);
	let deleting = $state.raw<Recording | null>(null);
	/** Kept while the dialog fades, so that its text doesn't change under the eyes. */
	let named = $state.raw<Recording | null>(null);

	let asked = 0;

	async function load() {
		const mine = ++asked;
		try {
			const all = await api.recordings();
			if (mine !== asked) return;
			recordings = all;
			problem = undefined;
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			if (mine === asked) problem = e.message;
		}
	}

	$effect(() => {
		void venue.recordings;
		// Whatever came in while the connection was lost.
		void venue.link;
		void load();
	});

	const phones = $derived(
		[...Map.groupBy(recordings ?? [], (r) => phoneOf(r).name)]
			.map(([name, theirs]) => ({ name, model: phoneOf(theirs[0]).model, count: theirs.length }))
			.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
	);
	/** Forgotten once its last recording is gone. */
	const only = $derived(phones.some((p) => p.name === phone) ? phone : null);
	const shown = $derived(
		(recordings ?? []).filter((r) => (!only || phoneOf(r).name === only) && found(r, query.trim()))
	);
	const visits = $derived(visitsOf(shown));

	const count = (n: number) => (n === 1 ? '1 recording' : `${n} recordings`);

	function ask(r: Recording) {
		deleting = named = r;
	}

	async function remove() {
		const { id: gone } = deleting!;
		await api.removeRecording(gone);
		const order = visits.flatMap((v) => v.recordings);
		const at = order.findIndex((r) => r.id === gone);
		const next = order[at + 1] ?? order[at - 1];
		recordings = recordings?.filter((r) => r.id !== gone);
		// The button that asked is gone, and the keyboard's place with it.
		setTimeout(() => document.getElementById(`${id}-row-${next?.id}`)?.focus());
	}

	const titleOf = (r: Recording) => testOf(r).title ?? r.name;
</script>

{#snippet drawing(picture: string | null)}
	<span class="drawing">
		{#if picture}<img src={picture} alt="" loading="lazy" />{/if}
	</span>
{/snippet}

<div class="page">
	<div class="about">
		<div class="title">
			<h2>Recordings</h2>
			<p role="status">
				{#if recordings?.length}
					{shown.length === recordings.length
						? count(shown.length)
						: `${shown.length} of ${count(recordings.length)}`}, {megabytes(sizeOf(shown))}
				{/if}
			</p>
		</div>
		{#if recordings && recordings.length > 1}
			<div class="tools">
				<div class="search">
					<Input
						label="Search the recordings"
						bare
						icon={IconSearch}
						type="search"
						placeholder="Test, phone, notes or file name"
						bind:value={query}
						onkeydown={(e) => e.key === 'Escape' && (query = '')}
					/>
				</div>
				{#if phones.length > 1}
					<div class="phones" role="group" aria-label="Only from this phone">
						<Button variant="quiet" pressed={!only} onclick={() => (phone = null)}>
							All phones
						</Button>
						{#each phones as p (p.name)}
							<Button
								variant="quiet"
								pressed={only === p.name}
								label={p.model ?? undefined}
								tipSide="bottom"
								onclick={() => (phone = only === p.name ? null : p.name)}
							>
								{p.name} <small class="figures">{p.count}</small>
							</Button>
						{/each}
					</div>
				{/if}
			</div>
		{/if}
		{#if problem}
			<p class="problem" role="alert">
				{recordings ? 'The list may be out of date' : "The recordings didn't load"}: {problem}.
				<Button onclick={load}>Try again</Button>
			</p>
		{/if}
	</div>

	{#if visits.length > 0}
		<div class="list">
			{#each visits as visit (visit.day)}
				<section aria-label={visit.day}>
					<h3>
						{visit.day}
						<small>{count(visit.recordings.length)}, {megabytes(visit.size)}</small>
					</h3>
					<ul role="list">
						{#each visit.recordings as r (r.id)}
							{@const test = testOf(r)}
							{@const from = phoneOf(r)}
							{@const start = startOf(r)}
							{@const notes = notesOf(r)}
							{@const open = unfolded === r.id}
							<li class={{ open }}>
								<div class="row">
									<button
										id="{id}-row-{r.id}"
										class="main"
										aria-expanded={open}
										aria-controls="{id}-{r.id}"
										onclick={() => (unfolded = open ? null : r.id)}
									>
										<span class="time figures">
											{#if start === null}<span class="sr-only">Time unknown</span>
											{:else}{clockTime(start)}{/if}
										</span>
										{@render drawing(from.picture)}
										<span class="what">
											<span class="test">
												<b>{titleOf(r)}</b>{test.about ? `, ${test.about}` : ''}<IconDown
													class="fold"
													aria-hidden="true"
												/>
											</span>
											<span class="from">
												{from.name}{#if from.model}<span class="model">, {from.model}</span>{/if}
											</span>
											{#if notes}<span class="notes">{notes}</span>{/if}
										</span>
										<span class="facts">
											{#if start !== null}<span class="at figures">{clockTime(start)} · </span>{/if}
											<span class="size figures">
												{r.durationMs === null ? '' : `${lasting(r.durationMs)} · `}{megabytes(
													r.size
												)}
											</span>
											<span class="by">
												Uploaded {start === null ? clockTime(r.uploadedAtMs) : ''} by {venue.nameOf(
													r.uploadedBy
												)}
											</span>
										</span>
									</button>
									{#if !readonly}
										<div class="actions">
											<Button
												icon={IconDownload}
												href={api.recordingUrl(r.id)}
												download="{r.name}.zip"
												aria-label="Download {titleOf(r)}, {r.name}"
											>
												Download
											</Button>
											<span class="trash">
												<Button
													variant="quiet"
													icon={IconTrash}
													label="Delete this recording"
													onclick={() => ask(r)}
												/>
											</span>
										</div>
									{/if}
								</div>
								{#if open}
									<div class="more" id="{id}-{r.id}">
										<dl>
											{#if start === null}
												<div>
													<dt>Recorded</dt>
													<dd>The phone didn't say when</dd>
												</div>
											{/if}
											{#each detailsOf(r) as [name, value] (name)}
												<div class={{ wide: value.length > 40 }}>
													<dt>{name}</dt>
													<dd>{value}</dd>
												</div>
											{/each}
											<div>
												<dt>Uploaded</dt>
												<dd>{fullDate(r.uploadedAtMs)}</dd>
											</div>
										</dl>
										{#if !readonly}
											<div class="delete">
												<Button variant="danger" icon={IconTrash} onclick={() => ask(r)}>
													Delete
												</Button>
											</div>
										{/if}
									</div>
								{/if}
							</li>
						{/each}
					</ul>
				</section>
			{/each}
		</div>
	{:else if recordings?.length}
		<div class="nothing">
			<p>
				No recording{only ? ` from ${only}` : ''} matches{query.trim()
					? ` “${query.trim()}”`
					: ' that'}.
			</p>
			<Button
				onclick={() => {
					query = '';
					phone = null;
				}}
			>
				Show all of them
			</Button>
		</div>
	{:else if recordings}
		<div class="nothing">
			<h3>No recordings yet</h3>
			<p>
				A paired phone uploads the walks it records in {lab.building} by itself, once it is on Wi-Fi.
				They then wait here to be downloaded for labtools.
			</p>
		</div>
	{:else if !problem}
		<div class="list" aria-busy="true" aria-label="Loading the recordings">
			{#each [1, 2, 3, 4, 5, 6] as i (i)}<div class="ghost"></div>{/each}
		</div>
	{/if}
</div>

<Confirm
	bind:open={() => !!deleting, (open) => !open && (deleting = null)}
	title="Delete this recording?"
	action="Delete for good"
	danger
	onconfirm={remove}
>
	{#if named}
		{@const start = startOf(named)}
		<p>
			<b>{titleOf(named)}</b>{testOf(named).about ? `, ${testOf(named).about}` : ''}, from {phoneOf(
				named
			).name}{start === null ? '' : ` on ${fullDate(start)}`}.
		</p>
		<p>
			It is deleted for everyone and can't be brought back. The phone still has its own copy only if
			nobody deleted it there.
		</p>
		<p class="path">{named.name}</p>
	{/if}
</Confirm>

{#snippet preview()}
	{#each [demoLab(), demoLab( [], { recordings: demoRecordings( [31, 27, 30, 18] ) } ), demoLab( [], { readonly: true } ), demoLab( [], { recordings: [] } )] as one, i (i)}
		<div style="block-size: {i === 3 ? 260 : 620}px; margin-inline: -24px; background: var(--bg)">
			<Self lab={one} />
		</div>
	{/each}
{/snippet}

<style>
	.page {
		--inside: 1080px;
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		block-size: 100%;
		container: page / inline-size;
	}

	.about {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 12px;
		inline-size: min(var(--inside), 100% - 48px);
		margin-inline: auto;
		padding-block: 24px 12px;
	}

	.title {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 14px;
	}

	h2 {
		font: var(--type-title-l);
	}

	p {
		color: var(--text-muted);
		font: var(--type-ui);
		text-wrap: pretty;
	}

	.problem {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 12px;
		color: var(--danger);
	}

	.tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 16px;
	}

	.search {
		flex: 0 1 340px;
	}

	.phones {
		display: flex;
		flex-wrap: wrap;
		gap: 2px;
	}

	.phones small {
		margin-inline-start: 3px;
		opacity: 0.8;
		font: var(--type-meta);
	}

	.list {
		position: relative;
		overflow-y: auto;
		padding-block-end: 32px;
	}

	section,
	.ghost {
		inline-size: min(var(--inside), 100% - 48px);
		margin-inline: auto;
	}

	h3 {
		position: sticky;
		inset-block-start: 0;
		z-index: 1;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 12px;
		margin-inline: -2px;
		padding: 14px 6px 8px;
		background: var(--bg);
		font: var(--type-title-s);
	}

	h3 small {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	ul {
		margin-block-end: 14px;
		overflow: clip;
		border-radius: var(--r-md);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	/* Long lists only cost what is on screen. */
	li {
		content-visibility: auto;
		contain-intrinsic-size: auto 64px;
	}

	li + li {
		border-block-start: 1px solid var(--hairline);
	}

	.row {
		display: flex;
		align-items: center;
		gap: 4px;
		padding-inline-end: 12px;
	}

	.main {
		flex: 1;
		display: grid;
		grid-template-columns: 44px 26px minmax(0, 1fr) auto;
		align-items: center;
		gap: 14px;
		min-inline-size: 0;
		min-block-size: 64px;
		padding: 10px 12px 10px 18px;
		text-align: start;
	}

	.main:focus-visible {
		outline-offset: -3px;
		border-radius: var(--r-md);
	}

	@media (hover: hover) {
		.row:hover {
			background: var(--surface-hover);
		}
	}

	.time {
		font: var(--type-ui);
		color: var(--text-muted);
	}

	.drawing {
		display: grid;
		place-items: center;
		block-size: 40px;
	}

	.drawing img {
		max-inline-size: 28px;
		max-block-size: 40px;
	}

	.what {
		display: grid;
		gap: 1px;
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}

	b {
		color: var(--text);
		font-weight: 500;
	}

	.test :global(.fold) {
		display: inline;
		inline-size: 11px;
		block-size: 11px;
		margin-inline-start: 7px;
		vertical-align: -1px;
		color: var(--text-muted);
		transition: rotate 140ms var(--ease-out);
	}

	.open .test :global(.fold) {
		rotate: 180deg;
	}

	.from,
	.facts {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.notes {
		font: var(--type-meta);
	}

	.facts {
		display: grid;
		justify-items: end;
		text-align: end;
	}

	.at {
		display: none;
	}

	.size {
		color: var(--text);
		font: var(--type-ui);
	}

	.actions {
		display: flex;
		align-items: center;
		gap: 2px;
	}

	.more {
		display: grid;
		gap: 14px;
		padding: 4px 20px 18px 102px;
	}

	dl {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
		gap: 10px 20px;
	}

	.wide {
		grid-column: 1 / -1;
	}

	dt {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	dd {
		margin: 0;
		font: var(--type-ui);
		overflow-wrap: anywhere;
	}

	.delete {
		display: none;
	}

	.nothing {
		display: grid;
		justify-items: center;
		align-content: center;
		gap: 12px;
		max-inline-size: 46ch;
		margin: auto;
		padding: 32px 16px;
		text-align: center;
		text-wrap: balance;
	}

	.nothing h3 {
		position: static;
		padding: 0;
		background: none;
	}

	.ghost {
		block-size: 64px;
		margin-block-end: 2px;
		border-radius: 6px;
		background: var(--surface);
		animation: wait 1.2s ease-in-out infinite alternate;
	}

	@keyframes wait {
		to {
			opacity: 0.5;
		}
	}

	.path {
		font: var(--type-meta);
		overflow-wrap: anywhere;
	}

	@container page (max-width: 760px) {
		.about,
		section,
		.ghost {
			inline-size: calc(100% - 24px);
		}

		.about {
			padding-block-start: 16px;
		}

		.search {
			flex: 1 1 100%;
		}

		.phones {
			flex: 1 1 100%;
			min-inline-size: 0;
			flex-wrap: nowrap;
			margin-inline: -12px;
			padding-inline: 12px;
			overflow-x: auto;
			scrollbar-width: none;
		}

		.main {
			grid-template: 'picture what' auto 'picture facts' auto / 26px minmax(0, 1fr);
			gap: 1px 14px;
			padding: 10px 4px 10px 14px;
		}

		.drawing {
			grid-area: picture;
		}

		.what {
			grid-area: what;
		}

		.time {
			display: none;
		}

		.facts {
			grid-area: facts;
			display: block;
			text-align: start;
			overflow-wrap: anywhere;
		}

		.facts .at {
			display: inline;
		}

		.size {
			color: inherit;
			font: inherit;
		}

		.by::before {
			content: '· ';
		}

		.actions :global(.button > span) {
			position: absolute;
			clip-path: inset(50%);
		}

		.actions :global(.button) {
			inline-size: 44px;
			min-block-size: 44px;
			padding: 0;
		}

		.trash {
			display: none;
		}

		.more {
			padding-inline: 54px 16px;
		}

		.delete {
			display: block;
		}
	}

	/* A low window needs its height for the list. */
	@media (max-width: 800px), (max-height: 560px) {
		.page {
			display: block;
			overflow-y: auto;
		}

		.list {
			overflow: visible;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.ghost {
			animation: none;
		}

		.test :global(.fold) {
			transition: none;
		}
	}
</style>
