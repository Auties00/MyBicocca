<script lang="ts">
	import { session } from '#lib/data/session.svelte.ts';
	import MensaPage from '#lib/features/mensa/components/MensaPage.svelte';
</script>

{#key session.current?.account.id}
	<MensaPage />
{/key}
