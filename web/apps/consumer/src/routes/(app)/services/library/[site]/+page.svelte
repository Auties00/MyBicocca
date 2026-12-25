<script lang="ts">
	import { page } from '$app/state';
	import { session } from '#lib/data/session.svelte.ts';
	import { rememberLibrary } from '#lib/features/library/catalog.ts';
	import LibraryPage from '#lib/features/library/components/LibraryPage.svelte';

	const siteId = $derived(page.params.site ?? '');

	$effect(() => {
		if (session.current) rememberLibrary(session.current.account.id, siteId);
	});
</script>

<LibraryPage {siteId} />
