<script lang="ts">
	import { session } from '#lib/data/session.svelte.ts';
	import { reloadLessons } from '#lib/features/calendar/queries.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { CourseSelectionController } from '../controller.svelte.ts';
	import { selectionStore } from '../store.svelte.ts';
	import CourseSelection from './CourseSelection.svelte';

	interface Props {
		open: boolean;
	}

	let { open = $bindable() }: Props = $props();

	const controller = new CourseSelectionController();
	let saving = $state(false);

	/** Opens on what is saved for the career, or on the defaults when nothing ever was. */
	async function load(fresh: boolean) {
		const scope = session.current;
		if (!scope) return;
		const saved = await selectionStore(scope).load();
		if (fresh) controller.reset(saved);
		await controller.load(scope, saved);
	}

	$effect(() => {
		if (open) void load(true);
	});

	async function save() {
		const scope = session.current;
		if (!scope || !controller.ready || saving) return;
		saving = true;
		try {
			await selectionStore(scope).save(controller.selection);
			reloadLessons(scope);
			open = false;
			toast.show({ message: m.courses_manage_saved() });
		} finally {
			saving = false;
		}
	}
</script>

<!-- The Courses step again, from the calendar: the same list, saved on the spot. -->
<Overlay
	bind:open
	title={m.courses_manage()}
	subtitle={m.courses_manage_subtitle()}
	size="lg"
	dismissible={!saving}
>
	{#if open}
		<CourseSelection {controller} level={3} onretry={() => void load(false)} />
	{/if}
	{#snippet footer()}
		{#if controller.ready}
			<span class="count" aria-live="polite">
				{m.courses_selected_count({ count: controller.selection.length })}
			</span>
		{/if}
		<Button variant="ghost" disabled={saving} onclick={() => (open = false)}>
			{m.ui_cancel()}
		</Button>
		<Button variant="solid" loading={saving} disabled={!controller.ready} onclick={save}>
			{m.courses_manage_save()}
		</Button>
	{/snippet}
</Overlay>

<style>
	.count {
		align-self: center;
		margin-inline-end: auto;
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
