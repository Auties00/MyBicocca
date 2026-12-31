<script lang="ts">
	import App from '#lib/app/App.svelte';
	import { openInsights } from '#lib/app/source.svelte.ts';
</script>

<App insights={openInsights()} />
