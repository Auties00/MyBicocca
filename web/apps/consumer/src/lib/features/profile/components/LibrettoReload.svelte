<script lang="ts">
	import ReloadButton from '#lib/features/services/components/ReloadButton.svelte';
	import { Libretto } from '../libretto.svelte.ts';

	/* Every page of the Profile reads the record book: this reloads it, wherever the Profile stands. */
	const libretto = new Libretto();
</script>

<ReloadButton
	onrefresh={libretto.refresh}
	refreshing={libretto.refreshing}
	disabled={libretto.rows.data === undefined}
/>
