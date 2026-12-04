<script lang="ts">
	import IconArchive from '~icons/ph/archive';
	import IconCalendarBlank from '~icons/ph/calendar-blank';
	import IconInfo from '~icons/ph/info';
	import IconWarningCircle from '~icons/ph/warning-circle';
	import IconX from '~icons/ph/x';
	import {
		bundleContents,
		IMPORT_ACCEPT,
		importTargets,
		plannedEvents
	} from '#lib/features/calendars/imports.ts';
	import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import type { ImportFile, ImportPreview } from '#lib/features/calendars/transfer.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import FileDrop from '#lib/ui/FileDrop.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import IconChip from '#lib/ui/IconChip.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import RadioGroup from '#lib/ui/RadioGroup.svelte';
	import Select from '#lib/ui/Select.svelte';
	import Spinner from '#lib/ui/Spinner.svelte';
	import Switch from '#lib/ui/Switch.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { dayMonthYear } from '../format.ts';

	interface Props {
		manager: CalendarsManager;
	}

	let { manager }: Props = $props();

	const uid = $props.id();
	const imports = $derived(manager.imports);
	const files = $derived(imports?.files ?? []);
	const busy = $derived(imports?.importing === true);
	const state = $derived(
		manager.store?.state ?? { folders: [], calendars: [], settings: [], events: [] }
	);

	const targetOptions = $derived([
		{ value: '', label: m.calendars_import_target_new() },
		...importTargets(state).map((calendar) => ({ value: calendar.id, label: calendar.name }))
	]);
	const folderOptions = $derived([
		{ value: '', label: m.calendars_editor_no_folder() },
		...manager.catalog.folders.map((folder) => ({ value: folder.id, label: folder.name }))
	]);

	function kind(file: ImportFile): string {
		const source = file.source;
		if (source.kind === 'ics') return m.calendars_import_kind_ics();
		if (source.kind === 'problem') return '';
		if (source.bundle.purpose === 'share') return m.calendars_import_kind_share();
		const date = source.bundle.exportedAt.slice(0, 10);
		return /^\d{4}-\d{2}-\d{2}$/.test(date)
			? m.calendars_import_kind_backup_of({ date: dayMonthYear(date) })
			: m.calendars_import_kind_backup();
	}

	function problemText(problem: Extract<ImportPreview, { kind: 'problem' }>['problem']): string {
		switch (problem) {
			case 'too-large':
				return m.calendars_import_problem_too_large();
			case 'unsupported-version':
				return m.calendars_import_problem_version();
			case 'not-a-calendar':
				return m.calendars_import_problem_not_calendar();
		}
	}

	interface Fact {
		label: string;
		value: string;
	}

	const count = (value: number) => String(value);

	function period(first: string | null, last: string | null): string {
		if (first === null) return '';
		if (first === last) return dayMonthYear(first);
		return last === null
			? m.calendars_import_period_open({ first: dayMonthYear(first) })
			: m.calendars_import_period_range({ first: dayMonthYear(first), last: dayMonthYear(last) });
	}

	function icsFacts(preview: Extract<ImportPreview, { kind: 'ics' }>): Fact[] {
		const { plan } = preview.commit;
		const facts: Fact[] = [
			{ label: m.calendars_import_events(), value: count(plan.summary.events) }
		];
		facts.push({ label: m.calendars_import_new(), value: count(plan.inserted) });
		if (plan.updated + plan.revived > 0) {
			facts.push({
				label: m.calendars_import_updated(),
				value: count(plan.updated + plan.revived)
			});
		}
		if (plan.unchanged > 0) {
			facts.push({ label: m.calendars_import_unchanged(), value: count(plan.unchanged) });
		}
		return facts;
	}

	/** Why some events stay out, each with how many. */
	function icsSkips(preview: Extract<ImportPreview, { kind: 'ics' }>): [string, number][] {
		const { plan } = preview.commit;
		const { skipped } = preview.parsed;
		const rows: [string, number][] = [
			[m.calendars_import_skip_duplicates(), plan.duplicates.length],
			[m.calendars_import_skip_university(), skipped.systemEvents],
			[m.calendars_import_skip_cancelled(), plan.cancelled],
			[m.calendars_import_skip_older(), plan.older],
			[m.calendars_import_skip_malformed(), skipped.malformed],
			[m.calendars_import_skip_alarms(), skipped.alarms],
			[m.calendars_import_skip_unsupported(), skipped.unsupportedComponents]
		];
		return rows.filter(([, value]) => value > 0);
	}

	function warnings(preview: Extract<ImportPreview, { kind: 'ics' }>): string[] {
		const codes = new Set(preview.parsed.warnings.map((warning) => warning.code));
		const lines: string[] = [];
		if (codes.has('too-many-events')) lines.push(m.calendars_import_warn_truncated());
		if (codes.has('expanded-rule')) lines.push(m.calendars_import_warn_expanded());
		if (codes.has('invalid-rule')) lines.push(m.calendars_import_warn_invalid_rule());
		if (codes.has('unknown-time-zone') || codes.has('floating-time')) {
			lines.push(m.calendars_import_warn_time_zone());
		}
		return lines;
	}

	function bundleFacts(preview: Extract<ImportPreview, { kind: 'bundle' }>): Fact[] {
		return [
			{ label: m.calendars_import_events(), value: count(bundleContents(preview.bundle).events) },
			{ label: m.calendars_import_changes(), value: count(plannedEvents(preview.plan)) }
		];
	}

	/** Under the file's name: the days an .ics covers, the calendars a bundle holds. */
	function detail(preview: ImportPreview): string {
		if (preview.kind === 'ics') {
			const { summary } = preview.commit.plan;
			return period(summary.firstDate, summary.lastDate);
		}
		return preview.kind === 'bundle' ? bundleContents(preview.bundle).calendars.join(', ') : '';
	}

	function invalidRecords(preview: Extract<ImportPreview, { kind: 'bundle' }>): number {
		const { folders, calendars, settings, events } = preview.skipped;
		return folders + calendars + settings + events;
	}

	async function commit() {
		if (await imports?.commit()) manager.importing = false;
	}
</script>

{#snippet counts(items: Fact[], label: string)}
	<dl class="counts" aria-label={label}>
		{#each items as item (item.label)}
			<div class="count">
				<dt>{item.label}</dt>
				<dd>{item.value}</dd>
			</div>
		{/each}
	</dl>
{/snippet}

{#snippet skips(rows: [string, number][])}
	<div class="skips">
		<h4 class="skips-title">{m.calendars_import_skipped()}</h4>
		<dl class="skip-list">
			{#each rows as [label, value] (label)}
				<div class="skip">
					<dt>{label}</dt>
					<dd>{value}</dd>
				</div>
			{/each}
		</dl>
	</div>
{/snippet}

{#snippet notes(lines: string[])}
	<ul class="notes">
		{#each lines as line (line)}
			<li><IconInfo aria-hidden="true" />{line}</li>
		{/each}
	</ul>
{/snippet}

<Overlay bind:open={manager.importing} title={m.calendars_import_title()} dismissible={!busy}>
	{#if manager.importing && imports}
		<div class="import">
			{#if manager.volatile}
				<Banner
					tone="warning"
					title={m.calendars_volatile_title()}
					message={m.calendars_volatile_body()}
				/>
			{/if}

			<h3 class="sr-only" id="{uid}-files">{m.calendars_import_files()}</h3>
			{#each files as file (file.key)}
				{@const preview = file.preview}
				{@const headingId = `${uid}-${file.key}`}
				<section class="file" aria-labelledby={headingId}>
					<header class="head">
						<IconChip
							icon={preview.kind === 'problem'
								? IconWarningCircle
								: preview.kind === 'bundle'
									? IconArchive
									: IconCalendarBlank}
							tone={preview.kind === 'problem' ? 'danger' : 'accent'}
						/>
						<span class="text">
							<h3 class="name" id={headingId}>{file.name}</h3>
							{#if preview.kind !== 'problem'}
								{@const more = detail(preview)}
								<span class="kind">{kind(file)}</span>
								{#if more}<span class="kind">{more}</span>{/if}
							{/if}
						</span>
						<IconButton
							icon={IconX}
							label={m.calendars_import_remove({ name: file.name })}
							size="sm"
							disabled={busy}
							onclick={() => imports.remove(file.key)}
						/>
					</header>

					{#if preview.kind === 'problem'}
						<p class="problem" role="alert">{problemText(preview.problem)}</p>
					{:else if preview.kind === 'ics'}
						{@const plan = preview.commit.plan}
						{@const skipped = icsSkips(preview)}
						{@const lines = warnings(preview)}
						{#if plan.summary.events === 0}
							<p class="empty">{m.calendars_import_no_events()}</p>
						{:else}
							{@render counts(icsFacts(preview), file.name)}
							{#if skipped.length > 0}{@render skips(skipped)}{/if}
							{#if plan.duplicates.length > 0 || file.keepDuplicates}
								<Switch
									label={m.calendars_import_keep_duplicates()}
									description={m.calendars_import_keep_duplicates_description()}
									bind:checked={file.keepDuplicates}
									disabled={busy}
								/>
							{/if}
							{#if lines.length > 0}{@render notes(lines)}{/if}
							<div class="fields">
								<Select
									label={m.calendars_import_target()}
									options={targetOptions}
									value={file.target.kind === 'existing' ? file.target.calendarId : ''}
									disabled={busy}
									onchange={(value: string) => file.setTarget(value)}
								/>
								{#if file.target.kind === 'new'}
									{@const target = file.target}
									<div class="pair">
										<TextField
											label={m.calendars_import_name()}
											value={target.name}
											placeholder={file.defaultName}
											maxlength={60}
											autocomplete="off"
											disabled={busy}
											oninput={(event) =>
												(file.target = { ...target, name: event.currentTarget.value })}
										/>
										{#if manager.catalog.folders.length > 0}
											<Select
												label={m.calendars_editor_folder()}
												options={folderOptions}
												value={target.folderId ?? ''}
												disabled={busy}
												onchange={(value: string) =>
													(file.target = { ...target, folderId: value || null })}
											/>
										{/if}
									</div>
								{/if}
							</div>
							{#if !file.writes && !imports.checking}
								<p class="empty">{m.calendars_import_nothing()}</p>
							{/if}
						{/if}
					{:else}
						{@const invalid = invalidRecords(preview)}
						{@render counts(bundleFacts(preview), file.name)}
						{#if invalid > 0}{@render skips([[m.calendars_import_skip_invalid(), invalid]])}{/if}
						{#if preview.bundle.purpose === 'backup'}
							<RadioGroup
								label={m.calendars_import_mode()}
								variant="cards"
								bind:value={file.mode}
								options={[
									{
										value: 'restore',
										label: m.calendars_import_mode_restore(),
										description: m.calendars_import_mode_restore_description(),
										disabled: busy
									},
									{
										value: 'copy',
										label: m.calendars_import_mode_copy(),
										description: m.calendars_import_mode_copy_description(),
										disabled: busy
									}
								]}
							/>
							{#if file.mode === 'restore'}
								<Switch
									label={m.calendars_import_apply_system()}
									bind:checked={file.applySystemSettings}
									disabled={busy}
								/>
							{/if}
						{:else}
							{@render notes([m.calendars_import_share_note()])}
						{/if}
						{#if !file.writes}
							<p class="empty">{m.calendars_import_nothing()}</p>
						{/if}
					{/if}
				</section>
			{/each}

			<FileDrop
				accept={IMPORT_ACCEPT}
				multiple
				disabled={busy || imports.reading}
				compact={files.length > 0}
				lead={m.calendars_import_drop()}
				release={m.calendars_import_drop_release()}
				or={m.calendars_import_or()}
				action={files.length > 0 ? m.calendars_import_add_more() : m.calendars_import_choose()}
				hint={m.calendars_import_hint()}
				labelledby="{uid}-files"
				onfiles={(picked) => void imports.add(picked)}
			/>
		</div>
	{/if}
	{#snippet footer()}
		{#if imports?.checking}
			<p class="status" role="status"><Spinner size={16} />{m.calendars_import_checking()}</p>
		{/if}
		<Button variant="ghost" disabled={busy} onclick={() => (manager.importing = false)}>
			{m.ui_cancel()}
		</Button>
		<Button variant="solid" loading={busy} disabled={!imports?.ready} onclick={() => void commit()}>
			{m.calendars_import()}
		</Button>
	{/snippet}
</Overlay>

<style>
	.import {
		display: grid;
		gap: 28px;
		padding-block-start: 4px;
	}

	.file {
		display: grid;
		gap: 14px;
	}

	.head {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
	}

	.text {
		display: grid;
		gap: 2px;
		min-inline-size: 0;
	}

	.name {
		overflow: hidden;
		font: var(--type-ui-strong);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.kind {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.problem {
		color: var(--danger);
		font: var(--type-ui);
	}

	/* The figures side by side, three to a row on a phone, as tiles of one card. */
	.counts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
		margin: 0;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1), var(--inner-light);
		overflow: hidden;
	}

	.count {
		display: grid;
		gap: 2px;
		padding: 12px 16px;
		box-shadow:
			1px 0 0 var(--hairline),
			0 1px 0 var(--hairline);
	}

	/* The type of the app's fact cards. */
	.count dt {
		color: var(--text-muted);
		font: var(--type-label);
		letter-spacing: 0.01em;
	}

	.count dd {
		margin: 0;
		font: var(--type-body-strong);
		font-size: 0.9375rem;
		font-variant-numeric: tabular-nums;
	}

	.empty {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.skips {
		display: grid;
		gap: 6px;
	}

	.skips-title {
		color: var(--text-muted);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	.skip-list {
		display: grid;
		margin: 0;
	}

	.skip {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding-block: 4px;
		box-shadow: 0 1px 0 var(--hairline);
		font: var(--type-ui);
	}

	.skip dd {
		margin: 0;
		color: var(--text-muted);
		font-variant-numeric: tabular-nums;
	}

	.notes {
		display: grid;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.notes li {
		display: grid;
		grid-template-columns: 16px minmax(0, 1fr);
		gap: 8px;
		text-wrap: pretty;
	}

	.notes :global(svg) {
		inline-size: 16px;
		block-size: 16px;
		margin-block-start: 1px;
	}

	.fields {
		display: grid;
		gap: 12px;
	}

	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
		gap: 12px;
		align-items: start;
	}

	.status {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		margin-inline-end: auto;
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
