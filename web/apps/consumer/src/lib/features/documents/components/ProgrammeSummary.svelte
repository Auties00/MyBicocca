<script lang="ts">
	import { academicYearLabel } from '#lib/data/academicYear.ts';
	import { formatNumber } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { AnnualEnrollment } from '../enrollments.ts';
	import { joinParts, sentenceCase } from '../text.ts';

	interface Props {
		/** The latest year, whose programme is the current one. */
		latest: AnnualEnrollment;
		/** The first year on record. */
		first: AnnualEnrollment;
	}

	let { latest, first }: Props = $props();

	const headingId = $props.id();
	const programme = $derived(
		joinParts([
			latest.courseTypeDescription && sentenceCase(latest.courseTypeDescription),
			latest.degreeClassCode,
			latest.degreeClassDescription && sentenceCase(latest.degreeClassDescription)
		])
	);
</script>

<!-- The programme the latest year belongs to, and where the student stands in it. -->
<section class="summary" aria-labelledby={headingId}>
	<div class="lead">
		<h2 class="overline" id={headingId}>{m.documents_enrollments_overview_overline()}</h2>
		{#if latest.courseDescription}
			<p class="course">{sentenceCase(latest.courseDescription)}</p>
		{/if}
		{#if programme}<p class="programme">{programme}</p>{/if}
	</div>

	<dl class="stats">
		{#if latest.courseYear > 0}
			<div class="stat">
				<dt class="label">{m.documents_enrollments_stat_year()}</dt>
				<dd class="value">
					{#if latest.courseDuration}
						{m.documents_enrollments_stat_year_value({
							year: formatNumber(latest.courseYear),
							total: formatNumber(latest.courseDuration)
						})}
					{:else}
						{formatNumber(latest.courseYear)}
					{/if}
				</dd>
			</div>
		{/if}
		{#if latest.minimumCredits}
			<div class="stat">
				<dt class="label">{m.documents_enrollments_stat_credits()}</dt>
				<dd class="value">{formatNumber(latest.minimumCredits)}</dd>
			</div>
		{/if}
		<div class="stat">
			<dt class="label">{m.documents_enrollments_stat_since()}</dt>
			<dd class="value">{academicYearLabel(first.academicYear)}</dd>
		</div>
	</dl>
</section>

<style>
	.summary {
		display: grid;
		gap: var(--sp-4);
		container-type: inline-size;
		padding: var(--sp-5);
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1), var(--inner-light);
	}

	.lead {
		min-inline-size: 0;
		display: grid;
		gap: var(--sp-1);
	}

	.overline {
		color: var(--accent-text);
		font: var(--type-overline);
		letter-spacing: var(--track-overline);
		text-transform: uppercase;
	}

	/* In the UI face: the page's title is the view's serif line. */
	.course {
		min-inline-size: 0;
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
		text-wrap: balance;
	}

	.programme {
		min-inline-size: 0;
		color: var(--text-muted);
		font: var(--type-meta);
		letter-spacing: var(--track-meta);
		text-wrap: pretty;
	}

	/* The figures: side by side when there is room, else one per line. */
	.stats {
		display: grid;
		margin: 0;
		border-block-start: 1px solid var(--hairline);
	}

	.stat {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--sp-3);
		padding-block: 12px;
	}

	.stat:not(:last-child) {
		box-shadow: 0 1px 0 var(--hairline);
	}

	.stat:last-child {
		padding-block-end: 0;
	}

	.label {
		color: var(--text-muted);
		font: var(--type-label);
	}

	.value {
		margin: 0;
		font: var(--type-title-s);
		letter-spacing: var(--track-title-s);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	@container (width >= 440px) {
		.stats {
			grid-auto-columns: minmax(0, 1fr);
			grid-auto-flow: column;
		}

		.stat {
			flex-direction: column;
			justify-content: flex-start;
			gap: 6px;
			padding: var(--sp-4) var(--sp-4) 0 0;
		}

		.stat:not(:last-child) {
			box-shadow: none;
		}

		.value {
			font: var(--type-title-m);
			letter-spacing: var(--track-title-m);
			font-variant-numeric: tabular-nums;
		}
	}

	@supports (corner-shape: squircle) {
		.summary {
			corner-shape: squircle;
			border-radius: calc(var(--r-lg) * 1.5);
		}
	}

	/* Values wrap. */
	/* A year is never broken: with no room beside its name it stands under it. */
	:global(html[data-large-text]) .stat {
		flex-wrap: wrap;
	}

	:global(html[data-large-text]) .value {
		white-space: normal;
		overflow-wrap: break-word;
	}
</style>
