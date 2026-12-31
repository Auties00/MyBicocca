<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import type { Change } from '@mybicocca/lab-server/protocol';
	import Button from '#lib/ui/Button.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { ApiError } from '#lib/api.ts';
	import Self from './ChangeList.svelte';
	import { demoLab } from './demo.ts';
	import { KIND_NAMES } from './editor.svelte.ts';
	import { keyOf } from './edits.ts';
	import { fieldName, valueText } from './fields.ts';
	import { countOf, titleOf } from './items.ts';
	import type { Lab } from './lab.ts';
	import { fullDate, when } from '#lib/when.ts';

	interface Props {
		lab: Lab;
		/** Only this item's changes; everyone's to everything otherwise. */
		of?: string;
	}

	let { lab, of }: Props = $props();

	const { venue, api, editor, readonly } = $derived(lab);
	const PAGE = 200;

	let changes = $state.raw<Change[]>([]);
	let more = $state(false);
	let status = $state<'loading' | 'ready' | 'failed'>('loading');
	let problem = $state('');

	const about = $derived.by(() => {
		if (!of) return {};
		const cut = of.indexOf(' ');
		return { kind: of.slice(0, cut) as Change['kind'], id: of.slice(cut + 1) };
	});

	let asked = 0;

	async function load(before?: number) {
		const mine = ++asked;
		if (changes.length === 0) status = 'loading';
		try {
			const page = await api.history({ ...about, before, limit: PAGE });
			if (mine !== asked) return;
			changes = before === undefined ? page : [...changes, ...page];
			more = page.length === PAGE;
			status = 'ready';
		} catch (e) {
			if (!(e instanceof ApiError) || mine !== asked) return;
			problem = e.message;
			status = 'failed';
		}
	}

	/** Reloads whenever the item, or anything if none is given, has a newer saved revision. */
	const newest = $derived(of ? venue.find(of)?.rev : venue.items);
	$effect(() => {
		void newest;
		void venue.waiting;
		const timer = setTimeout(() => void load(), 150);
		return () => clearTimeout(timer);
	});

	/** One entry per batch; a page can end inside one, so an unfinished one is left for later. */
	const batches = $derived.by(() => {
		const all = Map.groupBy(changes, (c) => c.rev);
		if (more && all.size > 1) all.delete(changes.at(-1)!.rev);
		return [...all.values()];
	});
	const cutOff = $derived(more && batches.length === 1 ? changes.at(-1)!.rev : null);

	function name(change: Change): string {
		const now = venue.find(keyOf(change));
		if (now) return titleOf(now);
		const { label, name, number } = (change.after ?? change.before ?? {}) as Record<string, string>;
		return label ?? name ?? number ?? KIND_NAMES[change.kind][0];
	}

	const verb = (c: Change) =>
		c.before === null ? 'Added' : c.after === null ? 'Deleted' : 'Changed';

	/** "Deleted CP3, changed 4 routes". */
	function summary(batch: readonly Change[]): string {
		const parts = ['Deleted', 'Added', 'Changed'].flatMap((did) => {
			const some = batch.filter((c) => verb(c) === did);
			if (some.length === 0) return [];
			const what = some.length === 1 ? name(some[0]) : countOf(some.map(keyOf), KIND_NAMES);
			return `${did.toLowerCase()} ${what}`;
		});
		const text = parts.join(', ');
		return text[0].toUpperCase() + text.slice(1);
	}
</script>

{#if status === 'loading'}
	<p class="note">Loading the history…</p>
{:else if status === 'failed'}
	<p class="note">
		The changes didn't load: {problem}.
		<button class="link" onclick={() => load()}>Try again</button>
	</p>
{:else if batches.length === 0}
	<p class="note">Nothing has been changed yet.</p>
{:else}
	<ol role="list">
		{#each batches as batch (batch[0].rev)}
			{@const first = batch[0]}
			<li>
				<p class="who">
					{venue.nameOf(first.by)},
					<span {@attach tooltip(() => ({ text: fullDate(first.atMs) }))}>{when(first.atMs)}</span>
				</p>
				{#if batch.length === 1}
					<p class="what">
						{#if !of}
							{verb(first)}
							{#if venue.find(keyOf(first))}
								<button class="link" onclick={() => editor.show(keyOf(first))}>{name(first)}</button
								>
							{:else}{name(first)}{/if}
						{:else}{verb(first)}{/if}
					</p>
					{#if first.before && first.after}
						<ul role="list" class="fields">
							{#each Object.keys(first.after) as key (key)}
								<li>
									{fieldName(first.kind, key, venue)}:
									<del>{valueText(key, first.before[key], venue)}</del>
									→ <ins>{valueText(key, first.after[key], venue)}</ins>
								</li>
							{/each}
						</ul>
					{/if}
				{:else}
					<p class="what">{summary(batch)}{cutOff === first.rev ? ' or more' : ''}</p>
				{/if}
				{#if !readonly && cutOff !== first.rev && !(of && first.before === null)}
					<button class="link back" onclick={() => venue.putBack(batch)}>Take this back</button>
				{/if}
			</li>
		{/each}
	</ol>
	{#if more}
		<Button variant="quiet" onclick={() => load(batches.at(-1)![0].rev)}>Show older changes</Button>
	{/if}
{/if}

{#snippet preview()}
	{@const demo = demoLab()}
	{@const edits = [
		{ op: 'set', kind: 'beacon', id: 'b1', fields: { place: 'Left of the door', z: 2.1 } } as const,
		{ op: 'delete', kind: 'checkpoint', id: 'c1' } as const
	]}
	<div
		style="inline-size: 320px"
		{@attach () => void setTimeout(() => edits.map((e) => demo.venue.edit([e])), 100)}
	>
		<Self lab={demo} />
	</div>
{/snippet}

<style>
	ol {
		display: grid;
	}

	ol > li {
		position: relative;
		display: grid;
		gap: 2px;
		padding-block: 10px;
	}

	.who {
		padding-inline-end: 92px;
	}

	.back {
		position: absolute;
		inset-block-start: 10px;
		inset-inline-end: 0;
		font: var(--type-meta);
	}

	ol > li + li {
		border-block-start: 1px solid var(--hairline);
	}

	.who,
	.note {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.what {
		font: var(--type-ui);
	}

	.fields {
		font: var(--type-meta);
		overflow-wrap: anywhere;
	}

	del {
		color: var(--text-muted);
	}

	ins {
		text-decoration: none;
	}

	.link {
		color: var(--accent-text);
		text-decoration: underline;
		text-underline-offset: 2px;
	}
</style>
