<script lang="ts">
	import IconArrowRight from '~icons/ph/arrow-right';
	import IconSealQuestion from '~icons/ph/seal-question-duotone';
	import { readAnew, readSince } from '#lib/data/doubts.svelte.ts';
	import { UnclearWrite } from '#lib/data/unclear.ts';
	import { bookingHref } from '#lib/features/exams/links.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import DetailHeader from '#lib/ui/DetailHeader.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import SectionHeader from '#lib/ui/SectionHeader.svelte';
	import { showWarning } from '#lib/ui/showWarning.ts';
	import { decide, decisionFailure } from '../decide.ts';
	import { gradeInWords, resultTitle } from '../format.ts';
	import { attempts, visibleChoice, type Choice, type ExamResult } from '../model.ts';
	import { doubts, useResultsView } from '../results.svelte.ts';
	import { studyPlanExamHref } from '../studyPlan.svelte.ts';
	import ArchiveRow from './ArchiveRow.svelte';
	import DecisionCard from './DecisionCard.svelte';
	import DetailSkeleton from './DetailSkeleton.svelte';
	import OutcomePanel from './OutcomePanel.svelte';
	import ResultHero from './ResultHero.svelte';

	interface Props {
		id: string;
	}

	let { id }: Props = $props();

	const view = useResultsView();
	const recordHref = studyPlanExamHref();
	const query = view.results.query;
	const result = $derived(view.results.find(id));
	const loaded = $derived(query.data !== undefined);
	const gate = new LoadingGate(() => query.status === 'pending');

	/** The decision taken here, reported where it was asked until the student moves on. */
	let outcome = $state<{ id: string; choice: Choice }>();
	let confirming = $state<Choice>();
	let deciding = $state(false);
	let outcomeHeading = $state<HTMLElement>();
	/* The dialog keeps its words while it closes over a result that just changed. */
	let asked = $state<ExamResult>();

	const decided = $derived(outcome?.id === id ? outcome.choice : undefined);
	/*
	 * An answer whose reply didn't decode counts as taken: it stands until the reload says the
	 * result still waits, and then the decision is offered again.
	 */
	const confirmed = $derived(
		decided !== undefined && result !== undefined && (result.choice === decided || !result.pending)
	);
	const scope = $derived(view.results.scope);
	const doubtId = $derived(scope && `${scope.account.id}/${scope.career.id}/${id}`);
	/** The last decision got no answer; what Esse3 holds, `reread` since, tells what became of it. */
	const doubt = $derived(doubtId === undefined ? undefined : doubts.of(doubtId));
	const reread = $derived(doubt !== undefined && readSince(query, doubt));
	let doubtBox = $state<HTMLElement>();

	$effect(() => {
		if (!doubt || !reread || !result || doubtId === undefined || result.pending) return;
		if (result.choice === doubt.what) outcome = { id, choice: doubt.what };
		doubts.clear(doubtId);
	});

	const others = $derived(
		result ? attempts(result, [...view.results.split.pending, ...view.results.split.archived]) : []
	);
	/* A grade accepted, or left standing past its deadline, belongs to the record book. */
	const recorded = $derived(
		result !== undefined && (visibleChoice(result) === 'accepted' || result.lapsed)
	);
	/* Under the page's title alone, or under the pane's beside the list. */
	const headingLevel = $derived(view.wide ? 3 : 2);
	const title = $derived(result ? resultTitle(result) : m.results_title());
	const uid = $props.id();

	function choose(choice: Choice) {
		if (doubtId !== undefined) doubts.clear(doubtId);
		asked = result;
		confirming = choice;
	}

	async function confirm(choice: Choice) {
		if (!scope || doubtId === undefined || view.results.closed || !asked) return;
		const at = doubtId;
		deciding = true;
		try {
			await decide(scope, asked, choice);
		} catch (error) {
			if (!(error instanceof UnclearWrite)) throw error;
			// Said on the page: here the button would send it again.
			doubts.raise(at, choice);
			confirming = undefined;
			return;
		} finally {
			deciding = false;
		}
		outcome = { id: asked.id, choice };
		confirming = undefined;
	}

	function showDoubt() {
		if (doubt) showWarning(doubtBox);
	}

	const dialogMessage = (choice: Choice) => {
		if (!asked) return '';
		const words = { exam: resultTitle(asked), grade: gradeInWords(asked.grade) };
		return choice === 'accepted' ? m.results_accept_body(words) : m.results_reject_body(words);
	};

	function guard(event: BeforeUnloadEvent) {
		if (deciding) event.preventDefault();
	}
</script>

<svelte:head>
	<title>{result ? `${title} · ` : ''}{m.results_title()} · {m.app_name()}</title>
</svelte:head>

<svelte:window onbeforeunload={guard} />

{#if !loaded}
	<div class="detail" aria-busy="true">
		<DetailHeader title="" loading={{ subtitle: false }} />
		{#if gate.visible}<DetailSkeleton />{/if}
	</div>
{:else if !result}
	<EmptyState
		size="page"
		icon={IconSealQuestion}
		title={m.results_not_found_title()}
		body={m.results_not_found_body()}
	>
		{#snippet action()}
			<Button href={shellHref('services/results')}>{m.results_back_to_list()}</Button>
		{/snippet}
	</EmptyState>
{:else}
	<article class={['detail', { beside: others.length > 0 }]}>
		<DetailHeader {title} eyebrow={result.code ?? undefined} eyebrowCode />

		<div class="main">
			<ResultHero {result} chip={!confirmed} />

			{#if decided && confirmed}
				<OutcomePanel
					choice={decided}
					code={result.code}
					recordHref={recordHref(result.code)}
					level={headingLevel}
					bind:heading={outcomeHeading}
				/>
			{:else if result.pending}
				{#if decided || doubt}
					<div bind:this={doubtBox}>
						<Banner
							tone="warning"
							title={m.results_unconfirmed_title()}
							message={doubt && !reread ? m.results_unclear() : m.results_unconfirmed_body()}
							role={doubt ? 'alert' : 'status'}
						>
							{#snippet actions()}
								<Button
									variant="outline"
									size="sm"
									loading={query.refreshing}
									onclick={() => readAnew(query, doubt)}
								>
									{m.results_check_again()}
								</Button>
							{/snippet}
						</Banner>
					</div>
				{/if}
				<!-- Accepting or refusing can't be undone: not offered again on what was read before the last one. -->
				{#if !doubt || reread}
					<DecisionCard
						{result}
						level={headingLevel}
						onchoose={choose}
						unavailable={view.results.closed ? m.common_career_closed_action() : undefined}
					/>
				{/if}
			{/if}

			{#if result.note}
				<blockquote class="note">
					<p class="note-label">{m.results_note_label()}</p>
					<p class="note-text">{result.note}</p>
				</blockquote>
			{/if}

			<!-- The booking's page holds the rest: the call, the room, the certificate of attendance. -->
			<div class="related">
				<Button
					variant="ghost"
					size="sm"
					trailingIcon={IconArrowRight}
					href={bookingHref(result.booking)}
				>
					{m.results_booking_link()}
				</Button>
				{#if recorded && !confirmed}
					<Button
						variant="ghost"
						size="sm"
						trailingIcon={IconArrowRight}
						href={recordHref(result.code)}
					>
						{m.results_open_study_plan()}
					</Button>
				{/if}
			</div>
		</div>

		{#if others.length > 0}
			<section class="attempts" aria-labelledby="{uid}-attempts">
				<SectionHeader
					id="{uid}-attempts"
					title={m.results_attempts_heading()}
					level={headingLevel}
					variant="label"
				/>
				<ListGroup>
					{#each others as attempt (attempt.id)}
						<ArchiveRow result={attempt} attempt />
					{/each}
				</ListGroup>
			</section>
		{/if}
	</article>
{/if}

<ConfirmDialog
	open={confirming === 'accepted'}
	title={m.results_accept_title()}
	message={dialogMessage('accepted')}
	confirmLabel={m.results_accept_confirm()}
	onconfirm={() => confirm('accepted')}
	errorMessage={decisionFailure}
	oncancel={() => (confirming = undefined)}
	onclosed={showDoubt}
	returnFocus={() => outcomeHeading}
/>
<ConfirmDialog
	open={confirming === 'rejected'}
	title={m.results_reject_title()}
	message={dialogMessage('rejected')}
	confirmLabel={m.results_reject_confirm()}
	tone="danger"
	onconfirm={() => confirm('rejected')}
	errorMessage={decisionFailure}
	oncancel={() => (confirming = undefined)}
	onclosed={showDoubt}
	returnFocus={() => outcomeHeading}
/>

<style>
	.detail,
	.main {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-content: start;
		gap: var(--sp-4);
	}

	/* On a page of its own, wide: the other attempts stand beside the result. */
	@container (width >= 860px) {
		.beside {
			grid-template-columns: minmax(0, 1fr) minmax(300px, 360px);
			column-gap: var(--page-gap);
		}

		.beside > :global(:first-child) {
			grid-column: 1 / -1;
		}

		.beside > .attempts {
			margin-block-start: 0;
		}
	}

	.attempts {
		display: grid;
		gap: var(--sp-2);
		margin-block-start: var(--sp-2);
	}

	.related {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-1) var(--sp-2);
		margin-inline-start: -12px;
	}

	.note {
		display: grid;
		gap: 4px;
		margin: 0;
		padding: var(--sp-3) var(--sp-4);
		border-inline-start: 3px solid var(--accent);
		border-radius: var(--r-2xs) var(--r-sm) var(--r-sm) var(--r-2xs);
		background: var(--surface-sunken);
	}

	.note-label {
		color: var(--text-muted);
		font: var(--type-label);
	}

	.note-text {
		max-inline-size: var(--w-reading);
		white-space: pre-line;
		overflow-wrap: anywhere;
		text-wrap: pretty;
	}
</style>
