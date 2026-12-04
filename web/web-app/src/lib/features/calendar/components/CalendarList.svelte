<script lang="ts">
	import IconArrowRight from '~icons/ph/arrow-right';
	import IconCaretDown from '~icons/ph/caret-down';
	import IconDotsThreeVertical from '~icons/ph/dots-three-vertical';
	import IconEye from '~icons/ph/eye';
	import IconFolderSimplePlus from '~icons/ph/folder-simple-plus';
	import IconCalendarPlus from '~icons/ph/calendar-plus';
	import IconListChecks from '~icons/ph/list-checks';
	import IconPencilSimple from '~icons/ph/pencil-simple';
	import IconPlus from '~icons/ph/plus';
	import IconTrash from '~icons/ph/trash';
	import IconTrayArrowDown from '~icons/ph/tray-arrow-down';
	import IconTrayArrowUp from '~icons/ph/tray-arrow-up';
	import type { CatalogCalendar } from '#lib/features/calendars/catalog.ts';
	import { calendarName, type CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import type { CalendarFolder, CalendarId } from '#lib/features/calendars/model.ts';
	import {
		calendarSwatch,
		groupVisibility,
		type CalendarSection
	} from '#lib/features/calendars/sections.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Menu, { type MenuEntry } from '#lib/ui/Menu.svelte';
	import { links } from '../links.ts';
	import { inProgressSwatch } from '../palette.ts';
	import CalendarCheck from './CalendarCheck.svelte';

	interface Props {
		manager: CalendarsManager;
		/**
		 * side: the calendar's side column, dense, the actions shown on hover; sheet and page: the
		 * app's lists, in the Calendari sheet and in Settings.
		 */
		variant: 'side' | 'sheet' | 'page';
		/** How many events of each calendar are on screen (side). */
		counts?: ReadonlyMap<CalendarId, number>;
		/** Whether a library account is linked; false adds how to show seats (side). */
		libraryLinked?: boolean | undefined;
		/** Opens the course selection, from the lessons' calendar. */
		onmanagecourses?: () => void;
		/** Opens the editor on a new event, from the Add menu (side). */
		onnewevent?: () => void;
	}

	let { manager, variant, counts, libraryLinked, onmanagecourses, onnewevent }: Props = $props();

	const uid = $props.id();
	const dense = $derived(variant === 'side');

	function sectionTitle(section: CalendarSection): string {
		switch (section.kind) {
			case 'university':
				return m.calendars_university();
			case 'other':
				return m.calendars_other();
			case 'folder':
				return section.folder.name;
		}
	}

	function description(entry: CatalogCalendar): string | undefined {
		if (entry.colorKey === null && entry.source === 'lesson') return m.calendars_course_colors();
		const file = entry.calendar?.origin?.fileName;
		return file ? m.calendars_imported_from({ name: file }) : undefined;
	}

	function calendarMenu(entry: CatalogCalendar): MenuEntry[] {
		const items: MenuEntry[] = [
			{
				label: m.calendars_show_only(),
				icon: IconEye,
				onselect: () => manager.showOnly(entry.id)
			},
			{
				label: m.calendars_edit(),
				icon: IconPencilSimple,
				onselect: () => manager.editCalendar(entry.id)
			}
		];
		/* The sheet and the page name it on the row; the side column has no room. */
		if (dense && entry.source === 'lesson' && onmanagecourses) {
			items.push({ label: m.courses_manage(), icon: IconListChecks, onselect: onmanagecourses });
		}
		/* Lessons and exams go out as a copy of today; the other feeds are not exported. */
		if (entry.source === null || entry.source === 'lesson' || entry.source === 'exam') {
			items.push({
				label: m.calendars_export(),
				icon: IconTrayArrowUp,
				onselect: () => manager.showExport({ format: 'ics', ids: [entry.id] })
			});
		}
		if (entry.editable) {
			items.push(
				{ separator: true },
				{
					label: m.calendars_delete(),
					icon: IconTrash,
					tone: 'danger',
					onselect: () => manager.askDeleteCalendar(entry.id)
				}
			);
		}
		return items;
	}

	function folderMenu(folder: CalendarFolder): MenuEntry[] {
		return [
			{
				label: m.calendars_new_calendar(),
				icon: IconCalendarPlus,
				onselect: () => manager.editCalendar(null, folder.id)
			},
			{
				label: m.calendars_edit(),
				icon: IconPencilSimple,
				onselect: () => manager.editFolder(folder.id)
			},
			{ separator: true },
			{
				label: m.calendars_delete(),
				icon: IconTrash,
				tone: 'danger',
				onselect: () => manager.askDeleteFolder(folder.id)
			}
		];
	}

	const addMenu: MenuEntry[] = $derived([
		...(onnewevent
			? [
					{ label: m.calendars_event_new(), icon: IconPlus, shortcut: ['n'], onselect: onnewevent },
					{ separator: true } as const
				]
			: []),
		{
			label: m.calendars_new_calendar(),
			icon: IconCalendarPlus,
			onselect: () => manager.editCalendar(null)
		},
		{
			label: m.calendars_new_folder(),
			icon: IconFolderSimplePlus,
			onselect: () => manager.editFolder(null)
		},
		{ separator: true },
		{ label: m.calendars_import(), icon: IconTrayArrowDown, onselect: manager.showImport }
	]);
</script>

{#snippet more(items: MenuEntry[], name: string)}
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
{/snippet}

{#snippet folderCheck(section: CalendarSection)}
	{@const visibility = groupVisibility(section.calendars)}
	<CalendarCheck
		swatch={undefined}
		checked={visibility === 'all'}
		indeterminate={visibility === 'some'}
		disabled={section.calendars.length === 0}
		aria-label={m.calendars_folder_visibility({ name: sectionTitle(section) })}
		onchange={(checked) =>
			manager.setVisible(
				section.calendars.map((entry) => entry.id),
				checked
			)}
	/>
{/snippet}

{#if manager.loaded}
	{#if dense}
		<div class="side">
			{#each manager.sections as section (section.id)}
				{@const headingId = `${uid}-${section.id}`}
				{@const collapsed = section.kind === 'folder' && section.folder.collapsed}
				<section class="group" aria-labelledby={headingId}>
					{#if section.kind === 'folder'}
						<div class="folder">
							{@render folderCheck(section)}
							<h2 id={headingId} class="folder-heading">
								<button
									type="button"
									class="folder-name"
									aria-expanded={!collapsed}
									onclick={() => manager.setCollapsed(section.folder.id, !collapsed)}
								>
									<span class="folder-title">{section.folder.name}</span>
									<IconCaretDown class={['caret', { collapsed }]} aria-hidden="true" />
								</button>
							</h2>
							<span class="more"
								>{@render more(folderMenu(section.folder), section.folder.name)}</span
							>
						</div>
					{:else}
						<h2 id={headingId} class="title">{sectionTitle(section)}</h2>
					{/if}
					{#if !collapsed}
						<ul class={['rows', { nested: section.kind === 'folder' }]}>
							{#each section.calendars as entry (entry.id)}
								{@const name = calendarName(entry)}
								<li class="row">
									<label class="toggle">
										<CalendarCheck
											swatch={calendarSwatch(entry)}
											checked={entry.visible}
											onchange={(checked) => manager.setVisible([entry.id], checked)}
										/>
										<span class="name">{name}</span>
									</label>
									<span class="count">{(entry.visible && counts?.get(entry.id)) || ''}</span>
									<span class="more">{@render more(calendarMenu(entry), name)}</span>
								</li>
							{:else}
								<li class="empty">{m.calendars_folder_empty()}</li>
							{/each}
						</ul>
					{/if}
				</section>
			{/each}
			<div class="foot">
				<Menu items={addMenu} label={m.calendars_add()}>
					{#snippet trigger(props)}
						<Button {...props} variant="ghost" size="sm" icon={IconPlus}>{m.calendars_add()}</Button
						>
					{/snippet}
				</Menu>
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
		</div>
	{:else}
		<div class="lists">
			{#if manager.volatile}
				<Banner
					tone="warning"
					title={m.calendars_volatile_title()}
					message={m.calendars_volatile_body()}
				/>
			{/if}
			{#each manager.sections as section (section.id)}
				{#snippet folderActions()}
					{#if section.kind === 'folder'}
						{@render folderCheck(section)}
						{@render more(folderMenu(section.folder), section.folder.name)}
					{/if}
				{/snippet}
				<ListGroup
					title={sectionTitle(section)}
					size="sm"
					level={variant === 'page' ? 2 : 3}
					actions={section.kind === 'folder' ? folderActions : undefined}
				>
					{#each section.calendars as entry (entry.id)}
						{@const name = calendarName(entry)}
						{#snippet check()}
							<CalendarCheck
								swatch={calendarSwatch(entry)}
								checked={entry.visible}
								onchange={(checked) => manager.setVisible([entry.id], checked)}
							/>
						{/snippet}
						{#snippet actions()}
							{#if entry.source === 'lesson' && onmanagecourses}
								<Button variant="ghost" size="sm" onclick={onmanagecourses}>
									{m.courses_manage()}
								</Button>
							{/if}
							{@render more(calendarMenu(entry), name)}
						{/snippet}
						<ListRow
							title={name}
							description={description(entry)}
							control={check}
							controlStart
							{actions}
						/>
					{:else}
						<ListRow title={m.calendars_folder_empty()} muted />
					{/each}
				</ListGroup>
			{/each}
			{#if !manager.hasOwn}
				<p class="hint-own">{m.calendars_own_empty()}</p>
			{/if}
		</div>
	{/if}
{/if}

<style>
	/* The side column's list: compact rows, so it fits beside the timeline. */
	.side {
		display: grid;
		gap: var(--sp-4);
	}

	.group {
		display: grid;
		gap: 2px;
	}

	.title {
		padding-inline: 6px;
		color: var(--text-muted);
		font: var(--type-overline);
		font-size: 0.6875rem;
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.rows {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.nested {
		padding-inline-start: 14px;
	}

	.row,
	.folder {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		min-block-size: 34px;
		border-radius: var(--r-2xs);
	}

	.folder {
		grid-template-columns: auto minmax(0, 1fr) auto;
		gap: 10px;
		padding-inline-start: 6px;
	}

	.toggle {
		display: flex;
		align-items: center;
		gap: 10px;
		min-inline-size: 0;
		padding: 6px;
		cursor: pointer;
	}

	.name {
		overflow: hidden;
		font: var(--type-ui);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.folder-heading {
		display: flex;
		min-inline-size: 0;
		font: inherit;
		letter-spacing: inherit;
	}

	.folder-name {
		display: flex;
		align-items: center;
		gap: 4px;
		min-inline-size: 0;
		padding-block: 6px;
		color: var(--text);
		text-align: start;
		cursor: pointer;
	}

	.folder-title {
		overflow: hidden;
		font: var(--type-ui-strong);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.folder-name :global(.caret) {
		flex: none;
		inline-size: 14px;
		block-size: 14px;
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
	.row .more {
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
	}

	@media (hover: hover) {
		.row:hover,
		.folder:hover {
			background: var(--state-hover);
		}

		.row .more,
		.folder .more {
			opacity: 0;
		}

		.row:is(:hover, :focus-within) .more,
		.folder:is(:hover, :focus-within) .more,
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

	.empty {
		padding: 6px;
		color: var(--text-muted);
		font: var(--type-meta);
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

	/* The sheet's and the page's lists. */
	.lists {
		display: grid;
		gap: var(--sp-5);
	}

	.hint-own {
		max-inline-size: 60ch;
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}
</style>
