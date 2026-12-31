<script lang="ts" module>
	export { preview };
</script>

<script lang="ts">
	import Self from './AppDialog.svelte';

	/** About what the dialog looks like that the Android app shows in its dark theme (MainShell.kt). */
	let { title, message }: { title: string; message: string } = $props();
</script>

<div class="phone" aria-label="How it looks in the app" role="group">
	<div class="dialog">
		<h3 class={{ empty: !title }}>{title || 'Title'}</h3>
		<p class={{ empty: !message }}>{message || 'Text'}</p>
		<span class="ok">OK</span>
	</div>
</div>

{#snippet preview()}
	<div style="display: grid; gap: 16px; inline-size: 340px">
		<Self
			title="EasyStaff is down"
			message={['The timetable is not there.', 'We told them.'].join('\n\n')}
		/>
		<Self title="" message="" />
	</div>
{/snippet}

<style>
	.phone {
		display: grid;
		align-items: center;
		min-block-size: 340px;
		padding: 28px 22px;
		border: 7px solid #000;
		border-radius: 38px;
		background: var(--app-surface);
	}

	.dialog {
		display: grid;
		gap: 16px;
		min-inline-size: 0;
		padding: 24px;
		border-radius: 28px;
		background: var(--app-surface-container-high);
		color: var(--app-on-surface);
	}

	h3 {
		font: 400 1.5rem / 2rem var(--font-ui);
		overflow-wrap: anywhere;
	}

	p {
		max-block-size: 260px;
		overflow-y: auto;
		color: var(--app-on-surface-variant);
		font: 400 0.875rem / 1.25rem var(--font-ui);
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}

	.empty {
		opacity: 0.5;
	}

	.ok {
		justify-self: end;
		padding: 10px 12px 0;
		color: var(--app-primary);
		font: 500 0.875rem / 1.25rem var(--font-ui);
	}
</style>
