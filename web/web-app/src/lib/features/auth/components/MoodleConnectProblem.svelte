<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import type { MoodleConnection } from '../moodleConnect.svelte.ts';

	interface Props {
		connection: MoodleConnection;
	}

	let { connection }: Props = $props();

	/* Moodle asks for confirmation, since the address carries no session key. */
	const LOGOUT_URL = 'https://elearning.unimib.it/login/logout.php';

	const message = $derived.by(() => {
		const failure = connection.failure;
		switch (failure?.reason) {
			case 'invalid_link':
				return m.auth_moodle_error_link();
			case 'refused':
				return m.auth_moodle_error_refused();
			case 'other_person':
				return m.auth_moodle_other_person({ name: failure.name });
			case 'no_connection':
				return m.auth_error_no_connection();
			case 'timeout':
				return m.auth_error_timeout();
			case 'unknown':
				return m.auth_error_unknown();
			case undefined:
				return undefined;
		}
	});
	const reason = $derived(connection.failure?.reason);
	/* The link was fine: the same one can be tried again. */
	const retryable = $derived(
		reason === 'no_connection' || reason === 'timeout' || reason === 'unknown'
	);
</script>

{#if message}
	<Banner tone={reason === 'other_person' ? 'warning' : 'danger'} {message} role="alert">
		{#snippet actions()}
			{#if reason === 'other_person'}
				<Button size="sm" variant="outline" href={LOGOUT_URL}>{m.auth_moodle_logout()}</Button>
				<Button
					size="sm"
					variant="ghost"
					loading={connection.pending}
					onclick={() => void connection.confirm()}
				>
					{m.auth_moodle_connect_anyway()}
				</Button>
			{:else if retryable}
				<Button
					size="sm"
					variant="outline"
					loading={connection.pending}
					onclick={() => void connection.retry()}
				>
					{m.common_retry()}
				</Button>
			{/if}
		{/snippet}
	</Banner>
{/if}
