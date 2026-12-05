<script lang="ts">
	import IconArrowDown from '~icons/ph/arrow-down';
	import IconArrowRight from '~icons/ph/arrow-right';
	import IconArrowUp from '~icons/ph/arrow-up';
	import IconCaretDown from '~icons/ph/caret-down';
	import IconDotsThreeVertical from '~icons/ph/dots-three-vertical';
	import IconEye from '~icons/ph/eye';
	import IconFolderSimplePlus from '~icons/ph/folder-simple-plus';
	import IconListChecks from '~icons/ph/list-checks';
	import IconPalette from '~icons/ph/palette';
	import IconPencilSimple from '~icons/ph/pencil-simple';
	import IconShareNetwork from '~icons/ph/share-network';
	import IconTrash from '~icons/ph/trash';
	import IconTrayArrowUp from '~icons/ph/tray-arrow-up';
	import { session } from '#lib/data/session.svelte.ts';
	import CareerName from '#lib/features/careers/CareerName.svelte';
	import {
		entryName,
		folderName,
		folderSubtitle,
		folderTag
	} from '#lib/features/calendars/labels.ts';
	import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import {
		entrySwatch,
		nodeEntries,
		nodeVisibility,
		type CalendarEntry,
		type FolderNode
	} from '#lib/features/calendars/tree.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Menu, { type MenuEntry } from '#lib/ui/Menu.svelte';
	import { links } from '../links.ts';
	import { inProgressSwatch } from '../palette.ts';
	import CalendarCheck from './CalendarCheck.svelte';

	interface Props {
		manager: CalendarsManager;
		/**
		 * side: the calendar's side column, dense, the actions shown on hover; sheet and page: the
		 * Calendari sheet and Settings, with room for what each feed is.
		 */
		variant: 'side' | 'sheet' | 'page';
		/** How many events of each feed are on screen (side). */
		counts?: ReadonlyMap<string, number>;
		/** Whether a library account is linked; false adds how to show seats (side). */
		libraryLinked?: boolean | undefined;
		/** Opens the course selection, from the lessons of the career it manages. */
		onmanagecourses?: () => void;
	}

	let { manager, variant, counts, libraryLinked, onmanagecourses }: Props = $props();

	const uid = $props.id();
	const dense = $derived(variant === 'side');
	const tree = $derived(manager.tree);
	const accountName = $derived(session.current?.account.displayName ?? '');
	/** The career whose courses "Gestisci corsi" edits: the one the course selection works on. */
	const managedCareer = $derived(session.current?.career.id);

	function entryDescription(node: FolderNode, entry: CalendarEntry): string | undefined {
		if (dense) return undefined;
		if (entry.source === 'lesson' && (node.kind === 'programme' || node.kind === 'imported')) {
			return m.calendars_course_count({ count: node.folder.courses.length });
		}
		if (entry.source === 'lesson' && entry.colorKey === null) return m.calendars_course_colors();
		return undefined;
	}

	function entryMenu(node: FolderNode, entry: CalendarEntry): MenuEntry[] {
		const items: MenuEntry[] = [
			{
				label: m.calendars_show_only(),
				icon: IconEye,
				onselect: () => manager.showOnly(entry.id)
			}
		];
		if (entry.recolorable) {
			items.push({
				label: m.calendars_color(),
				icon: IconPalette,
				onselect: () => manager.askColor(entry)
			});
		}
		if (
			entry.source === 'lesson' &&
			node.kind === 'career' &&
			node.career.id === managedCareer &&
			onmanagecourses
		) {
			items.push({ label: m.courses_manage(), icon: IconListChecks, onselect: onmanagecourses });
		}
		if (entry.source === 'lesson' || entry.source === 'exam') {
			items.push({
				label: m.calendars_export_ics(),
				icon: IconTrayArrowUp,
				onselect: () => manager.showExport({ ids: [entry.id] })
			});
		}
		return items;
	}

	function shareOf(node: FolderNode): (() => void) | undefined {
		if (node.kind === 'career') {
			return () => manager.showShare({ kind: 'career', careerId: node.career.id });
		}
		if (node.kind === 'programme' || node.kind === 'imported') {
			return () => manager.showShare({ kind: 'folder', folder: node.folder });
		}
		return undefined;
	}

	function folderMenu(node: FolderNode): MenuEntry[] {
		const items: MenuEntry[] = [];
		const share = shareOf(node);
		if (share) items.push({ label: m.calendars_share(), icon: IconShareNetwork, onselect: share });
		const exportable = nodeEntries(node).filter(
			(entry) => entry.source === 'lesson' || entry.source === 'exam'
		);
		if (exportable.length > 0) {
			items.push({
				label: m.calendars_export_ics(),
				icon: IconTrayArrowUp,
				onselect: () => manager.showExport({ ids: exportable.map((entry) => entry.id) })
			});
		}
		if (node.kind === 'programme' || node.kind === 'imported') {
			const folders = manager.store?.folders ?? [];
			const index = folders.findIndex((folder) => folder.id === node.folder.id);
			items.push({
				label: m.calendars_rename(),
				icon: IconPencilSimple,
				onselect: () => manager.askRename(node.folder)
			});
			if (index > 0) {
				items.push({
					label: m.calendars_move_up(),
					icon: IconArrowUp,
					onselect: () => manager.move(node.folder, -1)
				});
			}
			if (index >= 0 && index < folders.length - 1) {
				items.push({
					label: m.calendars_move_down(),
					icon: IconArrowDown,
					onselect: () => manager.move(node.folder, 1)
				});
			}
			items.push(
				{ separator: true },
				{
					label: m.calendars_delete(),
					icon: IconTrash,
					tone: 'danger',
					onselect: () => manager.askDelete(node.folder)
				}
			);
		}
		return items;
	}
</script>

{#snippet more(items: MenuEntry[], name: string)}
	{#if items.length > 0}
		<Menu {items} label={m.calendars_more_actions({ name })} placement="bottom-end">
			{#snippet trigger(props)}
				<IconButton
					{...props}
					icon={IconDotsThreeVertical}
					label={m.calendars_more_actions({ name })}
					size="sm"
				/>
			{/snippet}
		</Menu>
	{/if}
{/snippet}

{#snippet entryRow(node: FolderNode, entry: CalendarEntry, depth: number)}
	{@const name = entryName(entry)}
	{@const description = entryDescription(node, entry)}
	<li class="row entry" style:--depth={depth}>
		<label class="toggle">
			<CalendarCheck
				swatch={entrySwatch(entry)}
				checked={entry.visible}
				onchange={(checked) => manager.setVisible([entry.id], checked)}
			/>
			<span class="text">
				<span class="name">{name}</span>
				{#if description}<span class="description">{description}</span>{/if}
			</span>
		</label>
		{#if dense}
			<span class="count">{(entry.visible && counts?.get(entry.id)) || ''}</span>
		{/if}
		<span class="more">{@render more(entryMenu(node, entry), name)}</span>
	</li>
{/snippet}

{#snippet folderRow(node: FolderNode, depth: number)}
	{@const name = folderName(node, accountName)}
	{@const visibility = nodeVisibility(node)}
	{@const tag = folderTag(node)}
	{@const subtitle = folderSubtitle(node)}
	{@const share = shareOf(node)}
	{@const headingId = `${uid}-${node.id}`}
	<li
		class={[
			'row',
			'folder',
			{ dim: node.kind === 'career' && !node.open && visibility === 'none' }
		]}
		style:--depth={depth}
	>
		<CalendarCheck
			swatch={undefined}
			checked={visibility === 'all'}
			indeterminate={visibility === 'some'}
			aria-label={m.calendars_folder_visibility({ name })}
			onchange={(checked) => manager.setNodeVisible(node, checked)}
		/>
		<button
			type="button"
			class="folder-name"
			id={headingId}
			aria-expanded={!node.collapsed}
			onclick={() => manager.setCollapsed(node.id, !node.collapsed)}
		>
			<span class="text">
				{#if node.kind === 'career'}
					<CareerName label={node.label} open={node.open} />
				{:else}
					<span class="title-line">
						<span class="name strong">{name}</span>
						{#if tag}<span class={['tag', { accent: node.kind === 'imported' }]}>{tag}</span>{/if}
					</span>
					{#if subtitle && !dense}<span class="description">{subtitle}</span>{/if}
				{/if}
			</span>
			<IconCaretDown class={['caret', { collapsed: node.collapsed }]} aria-hidden="true" />
		</button>
		<span class="more">
			{#if share && !dense}
				<IconButton icon={IconShareNetwork} label={m.calendars_share()} size="sm" onclick={share} />
			{/if}
			{@render more(folderMenu(node), name)}
		</span>
	</li>
	{#if !node.collapsed}
		{#if node.kind === 'account'}
			{#each node.careers as career (career.id)}
				{@render folderRow(career, depth + 1)}
			{/each}
		{/if}
		{#each node.entries as entry (entry.id)}
			{@render entryRow(node, entry, depth + 1)}
		{/each}
	{/if}
{/snippet}

{#if manager.loaded}
	<div class={['list', variant]}>
		{#if manager.volatile && !dense}
			<Banner
				tone="warning"
				title={m.calendars_volatile_title()}
				message={m.calendars_volatile_body()}
			/>
		{/if}
		<ul class="tree" aria-label={m.calendars_title()}>
			{@render folderRow(tree.account, 0)}
			{#each tree.folders as node (node.id)}
				{@render folderRow(node, 0)}
			{/each}
		</ul>
		{#if dense}
			<div class="foot">
				<Button variant="ghost" size="sm" icon={IconFolderSimplePlus} onclick={manager.newFolder}>
					{m.calendars_new_folder()}
				</Button>
				{#if manager.anyHidden}
					<Button variant="ghost" size="sm" icon={IconEye} onclick={manager.showAll}>
						{m.calendars_show_all()}
					</Button>
				{/if}
			</div>
			<p class="key">
				<span
					class="calendar-swatch dot"
					aria-hidden="true"
					style:--sw-h={inProgressSwatch.hue}
					style:--sw-c={inProgressSwatch.chroma}
				></span>
				{m.calendar_in_progress()}
			</p>
			{#if libraryLinked === false}
				<a class="hint" href={links.library()}>
					{m.calendar_library_hint()}
					<IconArrowRight aria-hidden="true" />
				</a>
			{/if}
		{/if}
	</div>
{/if}

<style>
	.list {
		display: grid;
		gap: var(--sp-4);
	}

	.tree {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* Each level steps in under its folder, the checkboxes in a column of their own. */
	.row {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		min-block-size: 44px;
		padding-inline-start: calc(var(--depth) * 22px);
		border-radius: var(--r-xs);
	}

	.side .row {
		min-block-size: 34px;
		padding-inline-start: calc(var(--depth) * 14px);
		border-radius: var(--r-2xs);
	}

	.folder {
		grid-template-columns: auto minmax(0, 1fr) auto;
		gap: 10px;
		padding-inline-start: calc(var(--depth) * 22px + 8px);
	}

	.side .folder {
		padding-inline-start: calc(var(--depth) * 14px + 6px);
	}

	.folder.dim .text {
		opacity: 0.62;
	}

	.toggle {
		display: flex;
		align-items: center;
		gap: 10px;
		min-inline-size: 0;
		padding: 6px 8px;
		cursor: pointer;
	}

	.side .toggle {
		padding: 6px;
	}

	.text {
		display: grid;
		min-inline-size: 0;
	}

	.title-line {
		display: flex;
		align-items: baseline;
		gap: 8px;
		min-inline-size: 0;
	}

	.name {
		overflow: hidden;
		font: var(--type-ui);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.name.strong,
	.folder :global(.career .name) {
		font: var(--type-ui-strong);
	}

	.description {
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.tag {
		flex: none;
		color: var(--text-muted);
		font: var(--type-label);
	}

	.tag.accent {
		color: var(--accent-text);
	}

	.folder-name {
		display: flex;
		align-items: center;
		gap: 6px;
		min-inline-size: 0;
		padding-block: 6px;
		color: var(--text);
		text-align: start;
		cursor: pointer;
	}

	.folder-name :global(.caret) {
		flex: none;
		inline-size: 14px;
		block-size: 14px;
		margin-inline-start: auto;
		color: var(--text-muted);
		transition: transform var(--dur-fast) var(--ease-out);
	}

	.folder-name :global(.caret.collapsed) {
		transform: rotate(-90deg);
	}

	.folder-name:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 1px;
		border-radius: var(--r-2xs);
	}

	/* The count rests in the corner; the row's menu takes its place under the pointer. */
	.count,
	.entry .more {
		grid-column: 2;
		grid-row: 1;
		justify-self: end;
	}

	.count {
		padding-inline-end: 6px;
		color: var(--text-muted);
		font: var(--type-label);
		font-variant-numeric: tabular-nums;
	}

	.more {
		display: flex;
		align-items: center;
		gap: 2px;
	}

	@media (hover: hover) {
		.row:hover {
			background: var(--state-hover);
		}

		.row .more {
			opacity: 0;
		}

		.row:is(:hover, :focus-within) .more,
		.more:has(:global([aria-expanded='true'])) {
			opacity: 1;
		}

		.row:is(:hover, :focus-within) .count,
		.row:has(:global([aria-expanded='true'])) .count {
			visibility: hidden;
		}
	}

	@media (hover: none) {
		.count {
			display: none;
		}
	}

	.foot {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-inline-start: -4px;
	}

	.key {
		display: flex;
		align-items: center;
		gap: 10px;
		padding-inline: 6px;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.dot {
		inline-size: 12px;
		block-size: 12px;
		margin-inline: 5px;
		border-radius: 4px;
		background: var(--sw-container);
		box-shadow: inset 3px 0 0 var(--sw-accent);
	}

	.hint {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		justify-self: start;
		padding: 4px 6px;
		border-radius: var(--r-2xs);
		color: var(--accent-text);
		font: var(--type-meta);
		font-size: 0.75rem;
		text-decoration: none;
	}

	.hint :global(svg) {
		flex: none;
		inline-size: 14px;
		block-size: 14px;
	}

	@media (hover: hover) {
		.hint:hover {
			text-decoration: underline;
		}
	}

	.hint:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 1px;
	}
</style>
