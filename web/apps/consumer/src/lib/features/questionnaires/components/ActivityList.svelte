<script lang="ts">
	import IconChecks from '~icons/ph/checks';
	import SwipeTabs from '#lib/features/services/components/SwipeTabs.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Sections from '#lib/ui/Sections.svelte';
	import { activityMeta, statusLabel } from '../format.ts';
	import { activityHref } from '../links.ts';
	import type { QuestionnaireActivity } from '../model.ts';
	import type { Questionnaires } from '../questionnaires.svelte.ts';
	import StatusGlyph from './StatusGlyph.svelte';
	import Pieces from '#lib/ui/Pieces.svelte';

	interface Props {
		questionnaires: Questionnaires;
		/** The activity open beside the list. */
		selected?: number;
		/** Beside an open pane: drops the chevron so titles keep the width. */
		beside?: boolean;
	}

	let { questionnaires, selected, beside = false }: Props = $props();
</script>

<!-- Unnamed: the section around it names the group already. -->
{#snippet rows(activities: QuestionnaireActivity[])}
	<ListGroup>
		{#each activities as activity (activity.id)}
			{@const meta = activityMeta(activity)}
			{@const flagged = activity.status === 'partial' || activity.status === 'misconfigured'}
			{#snippet rowDescription()}
				<span class="meta">
					{#if meta}<span><Pieces parts={meta} /></span>{/if}
					{#if flagged}
						<span class={['status', activity.status]}>{statusLabel(activity.status)}</span>
					{/if}
				</span>
			{/snippet}
			<ListRow
				title={activity.name}
				description={meta || flagged ? rowDescription : undefined}
				href={activityHref(activity.id)}
				selected={activity.id === selected}
				chevron={!beside}
			>
				{#snippet leading()}<StatusGlyph status={activity.status} />{/snippet}
			</ListRow>
		{/each}
	</ListGroup>
{/snippet}

<SwipeTabs>
	<Sections
		label={m.questionnaires_title()}
		sections={[
			{
				id: 'todo',
				title: m.questionnaires_todo_heading(),
				caption:
					questionnaires.outstanding.length > 0 ? m.questionnaires_todo_description() : undefined,
				count: questionnaires.outstanding.length,
				content: todo
			},
			...(questionnaires.done.length > 0
				? [
						{
							id: 'done',
							title: m.questionnaires_done_heading(),
							count: questionnaires.done.length,
							content: done
						}
					]
				: [])
		]}
	/>
</SwipeTabs>

{#snippet todo()}
	{#if questionnaires.outstanding.length > 0}
		{@render rows(questionnaires.outstanding)}
	{:else}
		<!-- The same empty state as every list's, in the tone of a good outcome. -->
		<EmptyState icon={IconChecks} tone="success" title={m.questionnaires_all_done_title()} />
	{/if}
{/snippet}

{#snippet done()}
	{@render rows(questionnaires.done)}
{/snippet}

<style>
	.meta {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 8px;
	}

	.status {
		font-weight: 600;
	}

	.partial {
		color: var(--warning);
	}

	.misconfigured {
		color: var(--danger);
	}
</style>
