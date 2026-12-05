<script lang="ts">
	import { encodeQr, qrPath } from './encode.ts';

	interface Props {
		/** What the code holds, such as a link. */
		text: string;
		/** What a screen reader says of it. */
		label: string;
		/** The side in CSS pixels; it shrinks with its container. */
		size?: number;
	}

	let { text, label, size = 220 }: Props = $props();

	const matrix = $derived(encodeQr(text));
	/* Four modules of quiet zone around the symbol, as scanners expect. */
	const box = $derived(matrix.width + 8);
</script>

<!-- Black on white in both themes: phone cameras read a dark symbol on a light ground best. -->
<svg
	class="qr"
	role="img"
	aria-label={label}
	viewBox="-4 -4 {box} {box}"
	width={size}
	height={size}
	shape-rendering="crispEdges"
>
	<rect x="-4" y="-4" width={box} height={box} fill="#fff" />
	<path d={qrPath(matrix)} fill="#000" />
</svg>

<style>
	.qr {
		display: block;
		max-inline-size: 100%;
		block-size: auto;
		border-radius: var(--r-sm);
	}
</style>
