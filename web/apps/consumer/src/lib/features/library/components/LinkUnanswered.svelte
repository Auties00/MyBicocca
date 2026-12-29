<script lang="ts">
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import { libraryLinks } from '../account.svelte.ts';

	/* In place of what depends on the link, while the storage gives no answer about it. */
	const account = $derived(session.current?.account);
	const unanswered = $derived(account && libraryLinks.unanswered(account));
</script>

{#if account && unanswered}
	<ErrorState
		message={m.common_error_storage_not_answering()}
		onretry={() => void libraryLinks.ask(account)}
		retrying={unanswered.asking}
	/>
{/if}
