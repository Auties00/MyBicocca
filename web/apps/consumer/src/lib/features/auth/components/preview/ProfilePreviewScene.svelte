<script lang="ts">
	import { resolve } from '$app/paths';
	import IconCalculator from '~icons/ph/calculator';
	import { formatAverage } from '#lib/format/grades.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { creditsOf } from '#lib/features/profile/components/labels.ts';
	import StatTile from '#lib/features/profile/components/StatTile.svelte';
	import StudentCard from '#lib/features/profile/components/StudentCard.svelte';
	import TrendChart from '#lib/features/profile/components/TrendChart.svelte';
	import YearSummary from '#lib/features/profile/components/YearSummary.svelte';
	import { progress } from '#lib/features/profile/transcript.ts';
	import Card from '#lib/ui/Card.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import SectionHeader from '#lib/ui/SectionHeader.svelte';
	import PreviewAppShell, { type PreviewShellClass } from './PreviewAppShell.svelte';
	import {
		PREVIEW_PROFILE_GROUPS,
		PREVIEW_PROFILE_POINTS,
		PREVIEW_PROFILE_ROLLUP,
		PREVIEW_PROFILE_STATS,
		PREVIEW_STUDENT
	} from './previewData.ts';

	interface Props {
		sizeClass: PreviewShellClass;
	}

	let { sizeClass }: Props = $props();

	const summary = PREVIEW_PROFILE_STATS;
	const rollup = PREVIEW_PROFILE_ROLLUP;
</script>

<PreviewAppShell
	{sizeClass}
	active="profile"
	mobileTitle={m.profile_title()}
	mobileBack
	mobileAccountActive
>
	<Page width="dashboard">
		<PageHeader
			title={m.profile_title()}
			subtitle={m.profile_subtitle_bachelor({ programme: PREVIEW_STUDENT.programme })}
		/>

		<div class="board">
			<div class="grid">
				<div class="badge">
					<StudentCard
						accountId={PREVIEW_STUDENT.accountId}
						name={PREVIEW_STUDENT.name}
						number={PREVIEW_STUDENT.studentNumber}
						username={PREVIEW_STUDENT.username}
						photo={null}
					/>
				</div>

				<section class="stats">
					<div class="stats-head">
						<SectionHeader title={m.profile_statistics()} />
					</div>
					<div class="tiles">
						<StatTile
							href={resolve('profile/simulator?kind=arithmetic')}
							label={m.profile_arithmetic_average()}
							value={summary.arithmeticAverage}
							decimals={2}
							footer={{
								caption: m.profile_tile_exams_basis({ count: rollup.gradedExams })
							}}
							action={m.profile_calc_hypothetical()}
							icon={IconCalculator}
						/>
						<StatTile
							href={resolve('profile/simulator?kind=weighted')}
							label={m.profile_weighted_average()}
							value={summary.weightedAverage}
							decimals={2}
							footer={{
								caption: m.profile_base_110({
									value: formatAverage(summary.weightedAverage110 ?? 0)
								})
							}}
							action={m.profile_calc_hypothetical()}
							icon={IconCalculator}
						/>
						<StatTile
							href={resolve('profile/exams')}
							label={m.profile_exams_taken()}
							value={summary.passedExams}
							unit="/ {summary.plannedExams}"
							action={m.profile_libretto_open()}
							footer={{
								ratio: progress(summary.passedExams, summary.plannedExams),
								text: m.profile_exams_passed_of({
									passed: summary.passedExams,
									total: summary.plannedExams
								})
							}}
						/>
						<StatTile
							href={resolve('profile/exams?view=credits')}
							label={m.profile_credits_earned()}
							value={Math.trunc(summary.passedCredits)}
							unit="/ {Math.trunc(summary.totalCredits)}"
							action={m.profile_libretto_open()}
							footer={{
								ratio: progress(summary.passedCredits, summary.totalCredits),
								text: creditsOf(summary.passedCredits, summary.totalCredits)
							}}
						/>
					</div>
				</section>

				<section class="trend">
					<SectionHeader title={m.profile_trend()} />
					<Card>
						<TrendChart points={PREVIEW_PROFILE_POINTS} average={summary.arithmeticAverage} />
					</Card>
				</section>

				<section class="years">
					<SectionHeader
						title={m.profile_libretto_title()}
						link={{ href: resolve('profile/exams'), label: m.profile_libretto_open() }}
					/>
					<YearSummary groups={PREVIEW_PROFILE_GROUPS} />
				</section>
			</div>
		</div>
	</Page>
</PreviewAppShell>

<style>
	/* Exact ProfilePage.svelte container-query layout */
	.board {
		container: board / inline-size;
	}

	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-areas: 'badge' 'stats' 'trend' 'years';
		gap: var(--sp-6) var(--sp-6);
		align-items: start;
	}

	.badge {
		grid-area: badge;
		justify-self: center;
		inline-size: min(100%, 420px);
	}

	.stats {
		position: relative;
		grid-area: stats;
	}

	.trend {
		grid-area: trend;
	}

	.years {
		grid-area: years;
	}

	section {
		display: grid;
		gap: var(--sp-4);
		min-inline-size: 0;
	}

	.tiles {
		--tile-h: 122px;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		grid-auto-rows: 1fr;
		gap: var(--sp-3);
		container: tiles / inline-size;
	}

	@container tiles (width >= 460px) {
		.tiles > :global(*) {
			--tile-h: 142px;
		}
	}

	@container board (width >= 640px) {
		.grid {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			grid-template-areas: 'badge stats' 'trend trend' 'years years';
		}

		.badge {
			align-self: center;
			inline-size: 100%;
		}

		.stats {
			align-self: stretch;
		}

		.stats-head {
			position: absolute;
			inline-size: 1px;
			block-size: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}

		.tiles,
		.tiles > :global(*) {
			--tile-h: 112px;
			--tile-pad: 14px;
		}
	}

	@container board (width >= 900px) {
		.grid {
			grid-template-columns: minmax(340px, 400px) minmax(0, 1fr);
			grid-template-areas: 'badge stats' 'years trend';
			column-gap: var(--sp-7);
		}

		.trend,
		.years {
			grid-template-rows: auto 1fr;
			align-self: stretch;
		}
	}
</style>
