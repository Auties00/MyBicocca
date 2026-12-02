<script lang="ts">
	import CareerPicker from '#lib/features/auth/components/CareerPicker.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Wordmark from '#lib/ui/Wordmark.svelte';
</script>

<svelte:head>
	<title>{m.auth_career_title()} · {m.app_name()}</title>
</svelte:head>

<main id="main" class="career-page">
	<div class="career-shell">
		<div class="brand"><Wordmark size="lg" /></div>
		<CareerPicker />
	</div>
</main>

<style>
	.career-page {
		display: grid;
		place-items: center;
		min-block-size: 100dvh;
		padding: clamp(24px, 5vw, 48px) 20px;
		background: var(--bg);
	}

	.career-shell {
		display: grid;
		gap: 24px;
		inline-size: min(100%, 540px);
	}

	.brand {
		display: flex;
		justify-content: center;
	}
</style>
