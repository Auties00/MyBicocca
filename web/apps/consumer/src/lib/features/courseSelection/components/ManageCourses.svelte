<script lang="ts">
	import { untrack } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { backClosesWindow } from '#lib/ui/backClosesWindow.ts';
	import { careerTitle } from '#lib/format/names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import { toast } from '#lib/ui/toast.svelte.ts';
	import { manageSubtitle } from '../manage.ts';
	import { ManageCoursesController } from '../manage.svelte.ts';
	import CourseSelection from './CourseSelection.svelte';

	interface Props {
		open: boolean;
		/** The career whose courses it edits. */
		careerId: number | undefined;
	}

	let { open = $bindable(), careerId }: Props = $props();

	const manage = new ManageCoursesController();
	/** The dialog asking whether to drop the unsaved changes is open. */
	let discarding = $state(false);

	const career = $derived(manage.scope && careerTitle(manage.scope.career));

	$effect(() => {
		const id = careerId;
		/* Untracked: a session refreshed under an open list must not start it over. */
		if (open && id !== undefined) untrack(() => void manage.open(id));
	});

	/** Whether it may close now; unsaved changes ask first. */
	function mayClose(): boolean {
		if (manage.saving) return false;
		if (!manage.dirty) return true;
		discarding = true;
		return false;
	}

	async function save() {
		if (!(await manage.save())) return;
		open = false;
		toast.success(m.courses_manage_saved());
	}

	/* Back and typed addresses ask too; closing the tab gets the browser's own prompt. */
	beforeNavigate((navigation) => {
		if (!open || !manage.dirty || backClosesWindow(navigation)) return;
		navigation.cancel();
		if (navigation.type !== 'leave') discarding = true;
	});
</script>

<!-- The Courses step again, from the calendar: the same list, saved on the spot. -->
<Overlay
	bind:open
	title={m.courses_manage()}
	subtitle={manageSubtitle(career, manage.count)}
	size="lg"
	onlyWhileShown
	dismissible={!manage.saving}
	onbeforeclose={mayClose}
>
	<div class="content">
		<p class="intro">{m.courses_manage_intro()}</p>
		<CourseSelection controller={manage.courses} level={3} onretry={() => void manage.retry()} />
	</div>
	<!-- The header's count, said again as it changes. -->
	<span class="sr-only" aria-live="polite">
		{#if manage.count !== undefined}{m.courses_selected_count({ count: manage.count })}{/if}
	</span>
	{#snippet footer()}
		<Button
			variant="ghost"
			disabled={manage.saving}
			onclick={() => {
				if (mayClose()) open = false;
			}}
		>
			{m.ui_cancel()}
		</Button>
		<Button variant="solid" loading={manage.saving} disabled={!manage.dirty} onclick={save}>
			{m.courses_manage_save()}
		</Button>
	{/snippet}
</Overlay>

<ConfirmDialog
	bind:open={discarding}
	title={m.courses_manage_discard_title()}
	message={m.courses_manage_discard_body()}
	confirmLabel={m.courses_manage_discard_confirm()}
	cancelLabel={m.courses_manage_discard_keep()}
	tone="danger"
	onconfirm={() => {
		open = false;
	}}
/>

<style>
	.content {
		display: grid;
		gap: 16px;
	}

	.intro {
		max-inline-size: 60ch;
		color: var(--text-muted);
		font: var(--type-meta);
		text-wrap: pretty;
	}
</style>
