<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import type { Reauth } from '../reauth.svelte.ts';

	let { reauth }: { reauth: Reauth } = $props();

	const message = $derived.by(() => {
		if (reauth.needs.length > 1) return m.auth_reauth_bar_both();
		return reauth.isMoodle ? m.auth_reauth_bar_elearning() : m.auth_reauth_bar_esse3();
	});
</script>

<Banner tone="warning" {message}>
	{#snippet actions()}
		<Button variant="solid" size="sm" onclick={reauth.resume}>{m.auth_sign_in_button()}</Button>
	{/snippet}
</Banner>
