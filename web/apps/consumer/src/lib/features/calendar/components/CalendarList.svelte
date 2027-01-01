<script lang="ts">
	import IconArrowDown from '~icons/ph/arrow-down';
	import IconArrowRight from '~icons/ph/arrow-right';
	import IconArrowUp from '~icons/ph/arrow-up';
	import IconCaretDown from '~icons/ph/caret-down';
	import IconDotsThreeVertical from '~icons/ph/dots-three-vertical';
	import IconEye from '~icons/ph/eye';
	import IconGraduationCap from '~icons/ph/graduation-cap';
	import IconListChecks from '~icons/ph/list-checks';
	import IconPalette from '~icons/ph/palette';
	import IconPencilSimple from '~icons/ph/pencil-simple';
	import IconShareNetwork from '~icons/ph/share-network';
	import IconTrash from '~icons/ph/trash';
	import IconTrayArrowUp from '~icons/ph/tray-arrow-up';
	import { isOpenCareer } from '#lib/data/careers.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import CareerName from '#lib/features/careers/CareerName.svelte';
	import { entryName, groupName, groupSubtitle, groupTag } from '#lib/features/calendars/labels.ts';
	import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import {
		entrySwatch,
		nodeEntries,
		nodeVisibility,
		type CalendarEntry,
		type CalendarGroupNode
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
		/** Opens the course selection of a career, from its lessons. */
		onmanagecourses?: (careerId: number) => void;
	}

	let { manager, variant, counts, libraryLinked, onmanagecourses }: Props = $props();

	const uid = $props.id();
	const dense = $derived(variant === 'side');
	/*
	 * Firefox 115 on an Android tablet says it has a mouse and no finger. How many fingers the screen
	 * takes it says all the same.
	 */
	const takesFinger = navigator.maxTouchPoints > 0;
	const tree = $derived(manager.tree);
	const accountName = $derived(session.current?.account.displayName ?? '');

	function entryDescription(node: CalendarGroupNode, entry: CalendarEntry): string | undefined {
		if (dense) return undefined;
		if (entry.source === 'lesson' && (node.kind === 'programme' || node.kind === 'imported')) {
			return m.calendars_course_count({ count: node.calendar.courses.length });
		}
		if (entry.source === 'lesson' && entry.colorKey === null) return m.calendars_course_colors();
		return undefined;
	}

	function entryMenu(node: CalendarGroupNode, entry: CalendarEntry): MenuEntry[] {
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
			isOpenCareer(node.career) &&
			onmanagecourses
		) {
			const { id } = node.career;
			items.push({
				label: m.courses_manage(),
				icon: IconListChecks,
				onselect: () => onmanagecourses(id)
			});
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

	function shareOf(node: CalendarGroupNode): (() => void) | undefined {
		if (node.kind === 'career') {
			return () => manager.showShare({ kind: 'career', careerId: node.career.id });
		}
		if (node.kind === 'programme' || node.kind === 'imported') {
			return () => manager.showShare({ kind: 'calendar', calendar: node.calendar });
		}
		return undefined;
	}

	function groupMenu(node: CalendarGroupNode): MenuEntry[] {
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
			const calendars = manager.store?.calendars ?? [];
			const index = calendars.findIndex((calendar) => calendar.id === node.calendar.id);
			items.push({
				label: m.calendars_rename(),
				icon: IconPencilSimple,
				onselect: () => manager.askRename(node.calendar)
			});
			if (index > 0) {
				items.push({
					label: m.calendars_move_up(),
					icon: IconArrowUp,
					onselect: () => manager.move(node.calendar, -1)
				});
			}
			if (index >= 0 && index < calendars.length - 1) {
				items.push({
					label: m.calendars_move_down(),
					icon: IconArrowDown,
					onselect: () => manager.move(node.calendar, 1)
				});
			}
			items.push(
				{ separator: true },
				{
					label: m.calendars_delete(),
					icon: IconTrash,
					tone: 'danger',
					onselect: () => manager.remove(node.calendar)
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

{#snippet entryRow(node: CalendarGroupNode, entry: CalendarEntry, depth: number)}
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

{#snippet groupRow(node: CalendarGroupNode, depth: number)}
	{@const name = groupName(node, accountName)}
	{@const visibility = nodeVisibility(node)}
	{@const tag = groupTag(node)}
	{@const subtitle = groupSubtitle(node)}
	{@const share = shareOf(node)}
	{@const headingId = `${uid}-${node.id}`}
	<li
		class={[
			'row',
			'group',
			{ nested: depth > 0, dim: node.kind === 'career' && !node.open && visibility === 'none' }
		]}
		style:--depth={depth}
	>
		<CalendarCheck
			swatch={undefined}
			checked={visibility === 'all'}
			indeterminate={visibility === 'some'}
			aria-label={m.calendars_group_visibility({ name })}
			onchange={(checked) => manager.setNodeVisible(node, checked)}
		/>
		<button
			type="button"
			class="group-name"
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
			{@render more(groupMenu(node), name)}
		</span>
	</li>
	{#if !node.collapsed}
		{#if node.kind === 'account'}
			{#each node.careers as career (career.id)}
				{@render groupRow(career, depth + 1)}
			{/each}
		{/if}
		{#each node.entries as entry (entry.id)}
			{@render entryRow(node, entry, depth + 1)}
		{/each}
	{/if}
{/snippet}

{#if manager.loaded}
	<div class={['list', variant, { finger: takesFinger }]}>
		{#if manager.volatile && !dense}
			<Banner
				tone="warning"
				title={m.calendars_volatile_title()}
				message={m.calendars_volatile_body()}
			/>
		{/if}
		<ul class="groups" aria-label={m.calendars_title()}>
			<li class="group-card">
				<ul class="tree">
					{@render groupRow(tree.account, 0)}
				</ul>
			</li>
			{#each tree.calendars as node (node.id)}
				<li class="group-card">
					<ul class="tree">
						{@render groupRow(node, 0)}
					</ul>
				</li>
			{/each}
		</ul>
		{#if dense}
			<div class="foot">
				<Button
					variant="ghost"
					size="sm"
					icon={IconGraduationCap}
					onclick={manager.followProgramme}
				>
					{m.calendars_follow_programme()}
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

	.groups {
		display: grid;
		gap: var(--sp-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.page .groups {
		gap: var(--sp-4);
	}

	.side .groups {
		gap: var(--sp-2);
	}

	.page .group-card {
		padding: var(--sp-2);
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
	}

	.sheet .group-card + .group-card {
		padding-block-start: var(--sp-3);
		border-block-start: 1px solid var(--hairline);
	}

	.side .group-card + .group-card {
		padding-block-start: var(--sp-2);
		border-block-start: 1px solid var(--hairline);
	}

	.tree {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* Each level steps in under its group, the checkboxes in a column of their own. */
	.row {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		min-block-size: 44px;
		padding-inline: calc(var(--depth) * 22px) 4px;
		border-radius: var(--r-sm);
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	.side .row {
		min-block-size: 34px;
		padding-inline: calc(var(--depth) * 14px) 0;
		border-radius: var(--r-2xs);
	}

	.group {
		grid-template-columns: auto minmax(0, 1fr) auto;
		gap: 10px;
		padding-inline: calc(var(--depth) * 22px + 8px) 4px;
	}

	.page .group.nested,
	.sheet .group.nested {
		margin-block-start: 4px;
	}

	.side .group {
		padding-inline: calc(var(--depth) * 14px + 6px) 0;
	}

	/* A closed career with nothing shown recedes: its name in the muted ink, which still reads. */
	.group.dim .text {
		color: var(--text-muted);
	}

	.toggle {
		position: relative;
		isolation: isolate;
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
		flex-wrap: wrap;
		align-items: center;
		gap: 3px 8px;
		min-inline-size: 0;
	}

	/* The column is narrow: what a calendar is goes under its name, as a career's state does. */
	.side .title-line {
		display: grid;
		justify-items: start;
		gap: 1px;
	}

	.side .title-line .name {
		max-inline-size: 100%;
	}

	.name {
		overflow: hidden;
		font: var(--type-ui);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.name.strong,
	.group :global(.career .name) {
		font: var(--type-ui-strong);
	}

	.description {
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Enlarged, a name or its description takes the lines it needs: the row's buttons leave it too
	   little room for one. */
	:global(html[data-large-text]) .name,
	:global(html[data-large-text]) .description,
	:global(html[data-large-text]) .group :global(.career .name) {
		overflow: visible;
		overflow-wrap: anywhere;
		white-space: normal;
	}

	.tag {
		flex: none;
		padding: 1px 8px;
		border-radius: var(--r-pill);
		background: var(--surface-sunken);
		color: var(--text-muted);
		font: var(--type-label);
	}

	.tag.accent {
		background: var(--container);
		color: var(--on-container);
	}

	.side .tag {
		padding: 0;
		background: none;
	}

	.side .tag.accent {
		background: none;
		color: var(--accent-text);
	}

	.group-name {
		display: flex;
		align-items: center;
		gap: 6px;
		min-inline-size: 0;
		padding-block: 6px;
		color: var(--text);
		text-align: start;
		cursor: pointer;
	}

	.group-name :global(.caret) {
		flex: none;
		inline-size: 14px;
		block-size: 14px;
		margin-inline-start: 2px;
		color: var(--text-muted);
		transition: transform var(--dur-fast) var(--ease-out);
	}

	.side .group-name :global(.caret) {
		margin-inline-start: auto;
	}

	.group-name :global(.caret.collapsed) {
		transform: rotate(-90deg);
	}

	.group-name:focus-visible {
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

	.page .more :global(.btn),
	.sheet .more :global(.btn) {
		--fg: var(--text-muted);
	}

	@media (hover: hover) {
		.row:hover {
			background: var(--state-hover);
		}

		.page .row:is(:hover, :focus-within) .more :global(.btn),
		.sheet .row:is(:hover, :focus-within) .more :global(.btn),
		.page .more:has(:global([aria-expanded='true'])) :global(.btn),
		.sheet .more:has(:global([aria-expanded='true'])) :global(.btn) {
			--fg: var(--text);
		}
	}

	/*
	 * Only a mouse finds the side column's menus under the pointer: a touch screen (even one that
	 * also says it hovers, as Firefox on Android tablets does) shows them, and so does focus. A screen
	 * that takes a finger beside its mouse shows them too: some tablets claim a mouse as well.
	 */
	@media (hover: hover) {
		:global(:where(html[data-pointer='fine'])) .side .row .more {
			opacity: 0;
		}

		:global(:where(html[data-pointer='fine'])) .side .row:is(:hover, :focus-within) .more,
		:global(:where(html[data-pointer='fine'])) .side .more:has(:global([aria-expanded='true'])) {
			opacity: 1;
		}

		:global(:where(html[data-pointer='fine'])) .side .row:is(:hover, :focus-within) .count,
		:global(:where(html[data-pointer='fine']))
			.side
			.row:has(:global([aria-expanded='true']))
			.count {
			visibility: hidden;
		}
	}

	@media (hover: none), (pointer: none), (any-pointer: coarse) {
		.side .row .more {
			opacity: 1;
		}

		.count {
			display: none;
		}
	}

	.side.finger .row .more {
		opacity: 1;
	}

	.finger .count {
		display: none;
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

	/*
	 * A page zoomed to 300%: a row's menu was off the right edge, out of reach. The box and the menu share
	 * the first line, the name has the next to itself, and a level steps in by less.
	 */
	@media (width < 200px) {
		.list,
		.groups,
		.tree,
		.row {
			grid-template-columns: minmax(0, 1fr);
		}

		.group {
			grid-template-columns: auto minmax(0, 1fr);
		}

		.row,
		.group {
			padding-inline: calc(var(--depth) * 8px) 0;
		}

		/* The name starts under the menu, which is higher than the box, and grows with the text. */
		.toggle {
			grid-column: 1;
			grid-row: 1;
			flex-wrap: wrap;
			row-gap: max(10px, calc(var(--control-h-sm) - 28px));
			padding-inline: 0;
		}

		.toggle .text {
			flex: 1 1 100%;
		}

		.group-name {
			grid-column: 1 / -1;
			grid-row: 2;
		}

		.more,
		.entry .more {
			grid-column: -2;
			grid-row: 1;
			flex-wrap: wrap;
			align-self: start;
			justify-content: flex-end;
			justify-self: end;
		}

		.name,
		.description,
		.group :global(.career .name) {
			overflow-wrap: anywhere;
			white-space: normal;
		}

		.tag {
			flex: 0 1 auto;
		}
	}
</style>
