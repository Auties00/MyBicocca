<script lang="ts">
	import Skeleton from '#lib/ui/Skeleton.svelte';
</script>

<div class="card" aria-hidden="true">
	<div class="photo"><Skeleton variant="block" height="100%" radius="0" /></div>
	<div class="body">
		<span class="status"><Skeleton variant="text" width="50%" /></span>
		<span class="name"><Skeleton variant="text" width="60%" /></span>
		<span class="place"><Skeleton variant="text" width="45%" /></span>
	</div>
</div>

<style>
	.card {
		overflow: hidden;
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1), var(--inner-light);
	}

	.photo {
		aspect-ratio: 2 / 1;
	}

	/* LibraryCard's lines: the status beside the chairs, the name, the building. */
	.body {
		display: grid;
		gap: 2px;
		padding: 14px 16px 16px;
	}

	.status {
		min-block-size: 20px;
		margin-block-end: 8px;
		font: var(--type-meta);
	}

	.name {
		font: var(--type-title-s);
	}

	.place {
		font: var(--type-meta);
	}

	@supports (corner-shape: squircle) {
		.card {
			corner-shape: squircle;
			border-radius: calc(var(--r-lg) * 1.5);
		}
	}
</style>
