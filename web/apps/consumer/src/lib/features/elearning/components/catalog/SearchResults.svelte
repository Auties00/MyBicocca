<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import IconBookOpen from '~icons/ph/book-open-text';
	import IconCaretDown from '~icons/ph/caret-down';
	import IconCaretRight from '~icons/ph/caret-right';
	import IconFolder from '~icons/ph/folder-simple';
	import { academicYearLabel } from '#lib/data/academicYear.ts';
	import { formatNumber } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Pieces from '#lib/ui/Pieces.svelte';
	import type { AreaTint } from '../../catalog/areas.ts';
	import type { CatalogCourse, CatalogHit } from '../../catalog/model.ts';
	import { bareCode } from '../../courseCode.ts';
	import { catalogHref } from '../../links.ts';
	import type { Range } from '../../search/matcher.ts';
	import EnrolButton from './EnrolButton.svelte';
	import Highlight from './Highlight.svelte';

	interface Props {
		hits: readonly CatalogHit[];
		/** The accent of the area a row lies in. */
		tintOf: (area: string) => AreaTint;
		enrolled: ReadonlySet<number>;
		onenrol: (course: CatalogCourse) => void;
		label: string;
	}

	let { hits, tintOf, enrolled, onenrol, label }: Props = $props();

	const id = $props.id();
	/** Courses whose other editions are listed, by course id. */
	const expanded = new SvelteSet<number>();

	function toggle(course: number) {
		if (expanded.has(course)) expanded.delete(course);
		else expanded.add(course);
	}

	/** The code without its edition, which the row says as a year; whole where the search lit that part. */
	function codeOf(code: string, ranges: readonly Range[]): { text: string; ranges: Range[] } {
		const bare = bareCode(code);
		const cut = code.length - bare.length;
		return ranges.some(([start]) => start < cut)
			? { text: code, ranges: [...ranges] }
			: { text: bare, ranges: ranges.map(([start, end]) => [start - cut, end - cut]) };
	}

	const keyOf = (hit: CatalogHit) => (hit.kind === 'course' ? hit.course.id : `c${hit.key}`);
</script>

<ul class="hits" role="list" aria-label={label}>
	{#each hits as hit (keyOf(hit))}
		{@const tint = tintOf(hit.area)}
		<li class="row" style:--area-h={tint.hue} style:--area-c={tint.chroma}>
			{#if hit.kind === 'category'}
				{@const trail = hit.trail.join(' › ')}
				{@const courses = m.elearning_category_courses({
					count: hit.courses,
					shown: formatNumber(hit.courses)
				})}
				<a class="item category" href={catalogHref(hit.key)}>
					<span class="chip" aria-hidden="true"><IconFolder /></span>
					<span class="texts">
						<span class="name" lang="it"><Highlight text={hit.name} ranges={hit.nameRanges} /></span
						>
						<span class="facts"><Pieces parts={[...(trail ? [trail] : []), courses]} /></span>
					</span>
					<IconCaretRight class="caret" aria-hidden="true" />
				</a>
			{:else}
				{@const open = expanded.has(hit.course.id)}
				{@const code = codeOf(hit.course.code, hit.codeRanges)}
				{#snippet programme()}
					{#if hit.programme}
						<span lang="it"
							><a class="programme" href={catalogHref(hit.programme.key)}>{hit.programme.name}</a
							>{#if hit.part}, {hit.part}{/if}</span
						>
					{/if}
				{/snippet}
				{#snippet numbers()}
					<span class="code" translate="no"
						><Highlight text={code.text} ranges={code.ranges} /></span
					>
				{/snippet}
				{#snippet editions()}
					<button
						type="button"
						class="editions-toggle"
						aria-expanded={open}
						aria-controls="{id}-editions-{hit.course.id}"
						onclick={() => toggle(hit.course.id)}
					>
						{m.elearning_editions_more({ count: hit.editions.length })}
						<IconCaretDown class={open ? 'toggle-caret open' : 'toggle-caret'} aria-hidden="true" />
					</button>
				{/snippet}
				{@const facts = [
					...(hit.programme ? [{ text: programme }] : []),
					{ text: numbers },
					...(hit.year === null ? [] : [academicYearLabel(hit.year)]),
					...(hit.editions.length > 0 ? [{ text: editions }] : [])
				]}
				<div class="item course">
					<span class="chip" aria-hidden="true"><IconBookOpen /></span>
					<div class="texts">
						<span class="name" lang="it"
							><Highlight text={hit.course.name} ranges={hit.nameRanges} /></span
						>
						<span class={['facts', hit.programme && hit.editions.length > 0 && 'apart']}
							><Pieces parts={facts} /></span
						>
					</div>
					<span class="enrol">
						<EnrolButton course={hit.course} enrolled={enrolled.has(hit.course.id)} {onenrol} />
					</span>
				</div>
				{#if hit.editions.length > 0}
					<ul
						class="editions"
						id="{id}-editions-{hit.course.id}"
						aria-label={m.elearning_editions_of({ name: hit.course.name })}
						hidden={!open}
					>
						{#each hit.editions as edition (edition.course.id)}
							{@const period =
								edition.year === null ? m.elearning_period_none() : academicYearLabel(edition.year)}
							<li class="edition">
								<span class="period">{period}</span>
								<span class="code" translate="no">{bareCode(edition.course.code)}</span>
								<EnrolButton
									course={edition.course}
									enrolled={enrolled.has(edition.course.id)}
									{onenrol}
									label={m.elearning_enrol_edition({ name: edition.course.name, period })}
								/>
							</li>
						{/each}
					</ul>
				{/if}
			{/if}
		</li>
	{/each}
</ul>

<style>
	.hits {
		display: grid;
		/* Or a narrower window leaves the rows as wide as they were. */
		grid-template-columns: minmax(0, 1fr);
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.row {
		border-radius: var(--r-2xs);
		background: var(--surface);
		box-shadow: var(--inner-light);
		container-type: inline-size;
	}

	.row:first-child {
		border-start-start-radius: var(--r-lg);
		border-start-end-radius: var(--r-lg);
	}

	.row:last-child {
		border-end-start-radius: var(--r-lg);
		border-end-end-radius: var(--r-lg);
	}

	.item {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
		min-block-size: 60px;
		padding: 10px 12px 10px 14px;
		border-radius: inherit;
		color: var(--text);
		text-decoration: none;
	}

	.category {
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.category:hover {
			background: var(--surface-hover);
			transition-duration: 0s;
		}
	}

	.category:focus-visible {
		outline-offset: -2px;
	}

	.chip {
		display: grid;
		place-items: center;
		inline-size: 32px;
		block-size: 32px;
		border-radius: 10px;
		background: light-dark(
			oklch(93% calc(var(--area-c) * 0.4) var(--area-h)),
			oklch(30% calc(var(--area-c) * 0.45) var(--area-h))
		);
		color: light-dark(
			oklch(44% var(--area-c) var(--area-h)),
			oklch(82% calc(var(--area-c) * 0.7) var(--area-h))
		);
	}

	.chip :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	.texts {
		display: grid;
		gap: 2px;
		min-inline-size: 0;
	}

	.name {
		font: var(--type-ui);
		font-weight: 550;
		text-wrap: pretty;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	.facts {
		color: var(--text-muted);
		font: var(--type-meta);
		overflow-wrap: anywhere;
	}

	/*
	 * Where these facts take a second line, the button of the other editions can stand right under the
	 * programme's link: 12px from the link's middle at least, to press either (WCAG 2.5.8). Half a line
	 * is 0.56rem, and the button reaches some 3px over its own.
	 */
	.apart :global(.run) {
		row-gap: max(0px, 15.5px - 0.56rem);
	}

	.code,
	.period {
		font-variant-numeric: tabular-nums slashed-zero;
	}

	.programme {
		color: inherit;
		text-decoration: underline;
		text-decoration-color: var(--hairline-strong);
		text-underline-offset: 3px;
	}

	@media (hover: hover) {
		.programme:hover {
			color: var(--text);
			text-decoration-color: currentcolor;
		}
	}

	.item :global(.caret) {
		inline-size: 16px;
		block-size: 16px;
		color: var(--icon-subtle);
	}

	/* 24px tall, the least target to tap (WCAG 2.5.8); the margins keep the line as high as its text. */
	.editions-toggle {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-block-size: 24px;
		margin: -4px -6px;
		padding: 2px 6px;
		border-radius: var(--r-xs);
		color: light-dark(
			oklch(42% var(--area-c) var(--area-h)),
			oklch(82% calc(var(--area-c) * 0.7) var(--area-h))
		);
		font: var(--type-label);
		cursor: pointer;
		touch-action: manipulation;
	}

	@media (hover: hover) {
		.editions-toggle:hover {
			background: var(--state-hover);
		}
	}

	.editions-toggle :global(.toggle-caret) {
		inline-size: 12px;
		block-size: 12px;
		transition: transform var(--dur-base) var(--ease-out);
	}

	.editions-toggle :global(.toggle-caret.open) {
		transform: rotate(180deg);
	}

	/* Under the course's text, their buttons under its own. */
	.editions {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0 6px 8px 52px;
		list-style: none;
	}

	.editions[hidden] {
		display: none;
	}

	.edition {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
		min-block-size: 48px;
		padding: 5px 6px 5px 12px;
		border-radius: var(--r-sm);
		background: var(--surface-sunken);
	}

	.edition .period {
		font: var(--type-ui-strong);
		font-variant-numeric: tabular-nums;
	}

	.edition .code {
		color: var(--text-muted);
		font: var(--type-meta);
		font-variant-numeric: tabular-nums slashed-zero;
		overflow-wrap: anywhere;
	}

	/* A row too narrow for the knob beside its text puts it under. */
	@container (width < 260px) {
		.course {
			grid-template-columns: auto minmax(0, 1fr);
		}

		.enrol {
			grid-column: 2;
		}

		.editions {
			padding-inline-start: 6px;
		}
	}

	.row :global(mark) {
		--mark: light-dark(
			oklch(86% calc(var(--area-c) * 0.6 + 0.04) var(--area-h)),
			oklch(42% calc(var(--area-c) * 0.6 + 0.04) var(--area-h))
		);
	}
</style>
