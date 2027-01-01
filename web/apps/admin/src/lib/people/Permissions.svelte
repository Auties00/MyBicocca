<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import {
		NEW_PEOPLE_TAG,
		type Level,
		type Person,
		type Tag
	} from '@mybicocca/lab-server/protocol';
	import {
		ALL_RIGHTS,
		AREAS,
		covers,
		NO_RIGHTS,
		VIEWER_RIGHTS
	} from '@mybicocca/lab-server/rights';
	import { tick } from 'svelte';
	import IconView from '~icons/material-symbols/visibility-outline';
	import IconPlus from '~icons/material-symbols/add';
	import IconEdit from '~icons/material-symbols/edit-outline';
	import IconTag from '~icons/material-symbols/sell-outline';
	import { ApiError } from '#lib/api.ts';
	import Avatar from '#lib/ui/Avatar.svelte';
	import { HUES } from '#lib/ui/avatar.ts';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import Fold from '#lib/ui/Fold.svelte';
	import Ghost from '#lib/ui/Ghost.svelte';
	import PageHead from '#lib/ui/PageHead.svelte';
	import ShapeBadge from '#lib/ui/ShapeBadge.svelte';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { AREA_TEXTS, LEVEL_NAMES, summary } from './areas.ts';
	import { demoSite } from './demo.ts';
	import Self from './Permissions.svelte';
	import type { Site } from './site.svelte.ts';
	import TagChip from './TagChip.svelte';
	import TagEditor from './TagEditor.svelte';

	let { site }: { site: Site } = $props();

	const { me, account } = $derived(site);
	const sees = $derived(site.may('people', 'view'));
	const manages = $derived(site.may('people', 'edit'));
	const id = $props.id();

	let tags = $state.raw<Tag[]>();
	let people = $state.raw<Person[]>([]);
	let problem = $state<string>();
	/** The id of the tag being changed. */
	let changing = $state<string | null>(null);
	/** A tag that isn't on the server yet. */
	let made = $state.raw<Tag | null>(null);
	let deleting = $state.raw<Tag | null>(null);
	/** Kept while the dialog fades. */
	let named = $state.raw<Tag | null>(null);

	const admins = $derived(people.filter((p) => p.admin));
	const nameOf = (p: Person) => p.name ?? p.email;
	/** Without the admins who only have it because they came in as someone new. */
	const holding = (tag: Tag) =>
		people.filter((p) => p.tags.includes(tag.id) && !(p.admin && tag.id === NEW_PEOPLE_TAG));
	/** Those for whom it makes a difference: admins may do everything anyway. */
	const relying = (tag: Tag) => holding(tag).filter((p) => !p.admin);
	const rows = $derived(sees ? tags && (made ? [...tags, made] : tags) : undefined);

	const figures = $derived([
		{ value: `${tags?.length ?? 0}`, text: tags?.length === 1 ? 'tag' : 'tags' },
		{ value: `${admins.length}`, text: admins.length === 1 ? 'admin' : 'admins' }
	]);

	let asked = 0;

	async function load() {
		const mine = ++asked;
		try {
			const all = await Promise.all([account.tags(), account.people()]);
			if (mine !== asked) return;
			[tags, people] = all;
			problem = undefined;
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			if (mine === asked)
				problem = `${tags ? 'The tags may be out of date' : "The tags didn't load"}: ${e.message}`;
		}
	}

	$effect(() => {
		// Asked again now and then.
		void site.profiles;
		if (sees) void load();
	});

	function start() {
		const used = new Set(tags?.map((t) => t.hue));
		made = {
			id: crypto.randomUUID(),
			name: '',
			hue: HUES.find((h) => !used.has(h)) ?? HUES[0],
			rights: NO_RIGHTS
		};
		changing = made.id;
	}

	async function close() {
		const which = changing;
		changing = null;
		made = null;
		await tick();
		document
			.getElementById(which && tags?.some((t) => t.id === which) ? `${id}-${which}` : id)
			?.focus();
	}

	async function save(tag: Tag) {
		await account.saveTag(tag);
		tags = tags?.some((t) => t.id === tag.id)
			? tags.map((t) => (t.id === tag.id ? tag : t))
			: [...(tags ?? []), tag];
		made = null;
		void site.refresh();
	}

	async function remove() {
		const gone = deleting!;
		await account.deleteTag(gone.id);
		tags = tags?.filter((t) => t.id !== gone.id);
		changing = null;
		void site.refresh();
	}
</script>

{#snippet level(value: Level)}
	<span class={['level', value]} {@attach tooltip(() => ({ text: LEVEL_NAMES[value] }))}>
		{#if value === 'edit'}
			<ShapeBadge shape="cookie4" icon={IconEdit} size={36} />
		{:else if value === 'view'}
			<ShapeBadge shape="cookie4" icon={IconView} size={36} />
		{/if}
		<span class="sr-only">{LEVEL_NAMES[value]}</span>
	</span>
{/snippet}

{#snippet faces(who: Person[])}
	<span class="faces">
		{#each who.slice(0, who.length > 5 ? 4 : 5) as p (p.email)}
			<span class="one" {@attach tooltip(() => ({ text: nameOf(p) }))}>
				<Avatar
					id={p.email}
					name={nameOf(p)}
					picture={p.picture ? account.pictureUrl(p.picture) : undefined}
					size={30}
				/>
			</span>
		{:else}
			<span class="nobody">Nobody</span>
		{/each}
		{#if who.length > 5}<span class="more figures">+{who.length - 4}</span>{/if}
	</span>
	{#if who.length > 0}<span class="sr-only">{who.map(nameOf).join(', ')}</span>{/if}
{/snippet}

<div class="page">
	<PageHead
		look="permissions"
		icon={IconTag}
		shape="cookie4"
		title="Permissions"
		figures={tags ? figures : sees && !problem ? null : []}
	>
		{#snippet about()}
			{#if sees}
				A tag says what someone may do. With several tags they may do whatever any of them allows.
				{#if me.person?.admin}
					You give people tags, and choose the admins, under People.
				{:else if manages}
					You give tags to people under People.
				{/if}
			{:else}
				Your tags don't let you see this page.
			{/if}
		{/snippet}
		{#snippet aside()}
			{#if manages && tags}
				<Button {id} variant="primary" icon={IconPlus} disabled={!!made} onclick={start}>
					New tag
				</Button>
			{/if}
		{/snippet}
	</PageHead>

	{#if problem}
		<p class="problem" role="alert">
			{problem}.
			{#if !tags}<Button onclick={load}>Try again</Button>{/if}
		</p>
	{/if}

	{#if rows}
		<div class="sheet">
			<table>
				<thead>
					<tr>
						<th scope="col">Tag</th>
						{#each AREAS as area (area)}<th scope="col" class="area">{AREA_TEXTS[area].name}</th
							>{/each}
						<th scope="col" class="who">Given to</th>
						{#if manages}<th scope="col" class="act"><span class="sr-only">Change</span></th>{/if}
					</tr>
				</thead>
				<tbody>
					<tr>
						<th scope="row">
							<TagChip />
							<small class="summary">Everything</small>
						</th>
						{#each AREAS as area (area)}
							<td class="area">{@render level(ALL_RIGHTS[area])}</td>
						{/each}
						<td class="who">{@render faces(admins)}</td>
						{#if manages}<td class="act"></td>{/if}
					</tr>
					{#each rows as tag (tag.id)}
						{@const open = changing === tag.id}
						{#if tag !== made}
							<tr class={{ open }}>
								<th scope="row">
									<TagChip {tag} />
									<small class="summary">{summary(tag.rights)}</small>
								</th>
								{#each AREAS as area (area)}
									<td class="area">{@render level(tag.rights[area])}</td>
								{/each}
								<td class="who">{@render faces(holding(tag))}</td>
								{#if manages}
									{@const beyond = !covers(me.rights, tag.rights)}
									<td class="act">
										<Button
											id="{id}-{tag.id}"
											variant="quiet"
											icon={IconEdit}
											disabled={beyond}
											pressed={open || undefined}
											label={beyond
												? 'This tag allows more than you may do'
												: `Change what ${tag.name} allows`}
											onclick={() => {
												if (open) return void close();
												made = null;
												changing = tag.id;
											}}
										/>
									</td>
								{/if}
							</tr>
						{/if}
						<tr class="editor">
							<td colspan={AREAS.length + 3}>
								<Fold {open}>
									<div class="form">
										<TagEditor
											{tag}
											mine={me.rights}
											holders={tag === made ? undefined : relying(tag).length}
											onsave={save}
											onclose={() => void close()}
											ondelete={tag === made ? undefined : () => (deleting = named = tag)}
										/>
									</div>
								</Fold>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else if sees && !problem}
		<Ghost label="Loading the tags" height={240} />
	{/if}
</div>

<Confirm
	bind:open={() => !!deleting, (open) => !open && (deleting = null)}
	title="Delete the tag {named?.name}?"
	action="Delete"
	danger
	onconfirm={remove}
>
	{#if named}
		{@const who = relying(named)}
		{@const others = holding(named).length - who.length}
		<p>
			{#if who.length === 0}
				{others > 0 ? 'Only admins have it, who may do everything anyway.' : 'Nobody has it.'}
			{:else}
				{who.map(nameOf).join(', ')}
				{who.length === 1 ? 'loses' : 'lose'} it at once, and with it whatever their other tags don't
				allow.
			{/if}
		</p>
	{/if}
</Confirm>

{#snippet preview()}
	{@const some = demoSite({ ...NO_RIGHTS, map: 'view', recordings: 'view', people: 'edit' })}
	{@const looks = demoSite({ ...VIEWER_RIGHTS, people: 'view' })}
	{#each [demoSite(), some, looks] as one, i (i)}
		<div style="margin-inline: -24px; padding: 24px; background: var(--bg)">
			<Self site={one} />
		</div>
	{/each}
{/snippet}

<style>
	.page {
		--ghost: var(--surface);
		--ghost-round: var(--r-lg);
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
		inline-size: min(1080px, 100%);
		margin-inline: auto;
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

	.sheet {
		padding-inline: 6px;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	table {
		inline-size: 100%;
		border-collapse: collapse;
		text-align: start;
	}

	th,
	td {
		padding: 8px 10px;
		font: var(--type-ui);
		text-align: start;
		vertical-align: middle;
	}

	thead th {
		padding-block: 12px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	tr > :first-child {
		padding-inline-start: 14px;
	}

	tbody tr:not(.editor) > * {
		block-size: 54px;
		border-block-start: 1px solid var(--border);
	}

	.open > :first-child {
		border-start-start-radius: var(--r-md);
	}

	th small {
		display: block;
		margin-block-start: 3px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.summary {
		display: none;
	}

	thead th:first-child {
		inline-size: 176px;
	}

	.area {
		inline-size: 88px;
		padding-inline: 4px;
		text-align: center;
	}

	.who {
		inline-size: 132px;
		padding-inline-start: 18px;
	}

	.act {
		inline-size: 52px;
	}

	.level {
		--icon: 18px;
		display: inline-grid;
		place-items: center;
		inline-size: 36px;
		block-size: 36px;
		vertical-align: middle;
	}

	/* Filled, only an outline, or a dot: how much is allowed shows from far away. */
	.level.view {
		--shape: transparent;
		--ring: var(--border-strong);
		--ink: var(--text-muted);
	}

	.level.none::before {
		inline-size: 6px;
		block-size: 6px;
		border-radius: 50%;
		background: var(--border-strong);
		content: '';
	}

	.faces {
		display: flex;
		align-items: center;
	}

	.one {
		display: grid;
		border-radius: 50%;
		box-shadow: 0 0 0 2px var(--surface);
	}

	.one + .one {
		margin-inline-start: -6px;
	}

	.more {
		margin-inline-start: 6px;
	}

	.more,
	.nobody {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.editor > td {
		padding: 0;
	}

	.form {
		padding: 18px 20px;
		margin: 2px 0 10px;
		border-radius: var(--r-md);
		background: var(--surface-raised);
		box-shadow: 0 0 0 1px var(--border);
	}

	@media (max-width: 900px) {
		.area,
		thead {
			display: none;
		}

		.summary {
			display: block;
		}

		tbody tr:first-child:not(.editor) > * {
			border-block-start: 0;
		}

		.who {
			inline-size: 110px;
		}

		.form {
			padding: 14px;
		}
	}

	@media (max-width: 480px) {
		.who {
			display: none;
		}
	}
</style>
