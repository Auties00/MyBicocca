<script lang="ts" module>
	export { preview };

	const sample = $state<{ who: string | null }>({ who: null });
</script>

<script lang="ts">
	import { MAX_NAME } from '@mybicocca/lab-server/protocol';
	import { untrack } from 'svelte';
	import { on } from 'svelte/events';
	import { MediaQuery } from 'svelte/reactivity';
	import IconImage from '~icons/material-symbols/image-outline';
	import IconMinus from '~icons/material-symbols/remove';
	import IconPlus from '~icons/material-symbols/add';
	import IconTrash from '~icons/material-symbols/delete-outline';
	import Avatar from '#lib/ui/Avatar.svelte';
	import Button from '#lib/ui/Button.svelte';
	import Confirm from '#lib/ui/Confirm.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import Input from '#lib/ui/Input.svelte';
	import { ApiError } from '#lib/api.ts';
	import { atZoom, closer, cutOut, moved, wholeOf, zoomOf, type Crop } from './crop.ts';
	import type { Crowd } from './crowd.ts';
	import { DEMO_PROFILES, demoCrowd } from './demo.ts';
	import Logins from './Logins.svelte';
	import { shaOf } from '#lib/lab/photo.ts';
	import Self from './Profile.svelte';

	interface Props {
		crowd: Crowd;
		/** The email of the person to change; null while the dialog is closed. */
		who: string | null;
		/** Told of a new name or picture, or of logins linked or unlinked. */
		onchanged?: () => void;
	}

	let { crowd, who = $bindable(), onchanged }: Props = $props();

	const { account, me } = $derived(crowd);
	const id = $props.id();
	const touch = new MediaQuery('(pointer: coarse)');

	/** Stays while the dialog fades. */
	let email = $state('');
	let name = $state('');
	let picture = $state.raw<'kept' | 'none' | { image: ImageBitmap; crop: Crop }>('kept');
	let address = $state('');
	let badAddress = $state<string>();
	let problem = $state<string>();
	let getting = $state(false);
	let saving = $state(false);
	let over = $state(false);
	let leaving = $state(false);
	let chooser = $state<HTMLInputElement>();

	const known = $derived(
		crowd.profiles.get(email) ?? { email, name: null, picture: null, logins: [email] }
	);
	const old = $derived(known.picture ? account.pictureUrl(known.picture) : undefined);
	/** What the person changed, so that nothing else is overwritten. */
	let nameBefore = $state('');
	const changed = $derived(
		name.trim() !== nameBefore ||
			typeof picture === 'object' ||
			(picture === 'none' && !!known.picture)
	);

	$effect(() => {
		if (who === null) return;
		email = who;
		untrack(() => {
			asked++;
			nameBefore = name = known.name ?? '';
			show('kept');
			address = '';
			badAddress = problem = undefined;
			getting = saving = over = leaving = false;
		});
	});

	$effect(() => {
		// Someone else, or a login linked just now, gave them another name.
		const now = known.name ?? '';
		untrack(() => {
			if (name === nameBefore) name = nameBefore = now;
		});
	});

	function show(next: typeof picture): void {
		if (typeof picture === 'object') picture.image.close();
		picture = next;
	}

	function mayClose(): boolean {
		if (saving) return false;
		leaving = changed;
		return !changed;
	}

	const close = () => {
		if (mayClose()) who = null;
	};

	/** Counts the pictures asked for: only the last one matters. */
	let asked = 0;

	async function take(file: Blob & { name?: string }) {
		const mine = ++asked;
		problem = badAddress = undefined;
		getting = false;
		try {
			const image = await createImageBitmap(file);
			if (mine === asked && who !== null) show({ image, crop: wholeOf(image) });
			else image.close();
		} catch {
			if (mine !== asked) return;
			const called = file.name ? `“${file.name}”` : 'That';
			problem = file.type.startsWith('image/')
				? `${called} is a kind of picture this browser can't open. Save it as a JPEG or PNG first.`
				: `${called} isn't a picture.`;
		}
	}

	async function get(from: string) {
		address = from.trim();
		badAddress = problem = undefined;
		if (!address) return;
		if (!/^https:\/\/./.test(address)) {
			badAddress = 'It has to start with https://';
			return;
		}
		const mine = ++asked;
		getting = true;
		try {
			const file = await account.linkedPicture(address);
			if (mine === asked) await take(file);
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			if (mine !== asked) return;
			badAddress = `It didn't come: ${e.message}`;
			getting = false;
		}
	}

	/** The first picture among some files, or else the first file, to say what is wrong with it. */
	const pick = (files: FileList) =>
		[...files].find((f) => f.type.startsWith('image/')) ?? files.item(0);

	function drop(event: DragEvent) {
		event.preventDefault();
		over = false;
		const { files } = event.dataTransfer!;
		const file = pick(files);
		// A picture dragged from another page may come as its address only.
		const from = event.dataTransfer!.getData('text/uri-list').split('\n')[0];
		if (file) void take(file);
		else if (from) void get(from);
		else problem = "What you dropped isn't a picture.";
	}

	function paste(event: ClipboardEvent) {
		if (who === null || leaving || !event.clipboardData) return;
		const file = pick(event.clipboardData.files);
		if (file) {
			event.preventDefault();
			void take(file);
			return;
		}
		const text = event.clipboardData.getData('text/plain').trim();
		const field = event.target instanceof HTMLInputElement ? event.target : null;
		if (field && field.type === 'text') {
			// Typed words are the field's own business; a whole address can be fetched at once.
			if (field.id === `${id}-address` && !field.value && /^https:\/\/\S+$/.test(text)) {
				event.preventDefault();
				void get(text);
			}
			return;
		}
		if (/^https:\/\/\S+$/.test(text)) void get(text);
		else if (text) problem = "What you pasted isn't a picture or an address.";
	}

	async function save() {
		if (!changed) {
			who = null;
			return;
		}
		saving = true;
		problem = undefined;
		try {
			let sha = known.picture;
			if (picture === 'none') sha = null;
			else if (typeof picture === 'object') {
				const small = await cutOut(picture.image, picture.crop);
				sha = await shaOf(small);
				await account.putPicture(sha, small);
			}
			const now = name.trim();
			const kept = now === nameBefore;
			await account.saveProfile({
				email: known.email,
				name: kept ? known.name : now || null,
				picture: sha
			});
			who = null;
			onchanged?.();
		} catch (e) {
			problem = `It wasn't saved: ${e instanceof Error ? e.message : String(e)}.`;
		} finally {
			saving = false;
		}
	}

	/** The circle that stays, in pixels. */
	const WINDOW = 200;

	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- nothing renders it
	const fingers = new Map<number, { x: number; y: number }>();

	/** Shows the picture under the window, and lets it be dragged, pinched and zoomed. */
	function stage(node: HTMLElement) {
		const canvas = node.querySelector('canvas')!;
		$effect(() => {
			if (typeof picture !== 'object') return;
			const { image, crop } = picture;
			const { clientWidth: w, clientHeight: h } = node;
			canvas.width = w * devicePixelRatio;
			canvas.height = h * devicePixelRatio;
			const context = canvas.getContext('2d')!;
			context.scale(devicePixelRatio, devicePixelRatio);
			context.imageSmoothingQuality = 'high';
			const k = WINDOW / crop.size;
			const [x, y] = [w / 2 - WINDOW / 2 - crop.x * k, h / 2 - WINDOW / 2 - crop.y * k];
			context.fillStyle = '#fff';
			context.fillRect(x, y, image.width * k, image.height * k);
			context.drawImage(image, x, y, image.width * k, image.height * k);
		});
		const crop = (change: (crop: Crop, image: ImageBitmap) => Crop) => {
			if (typeof picture === 'object' && !saving)
				picture = { image: picture.image, crop: change(picture.crop, picture.image) };
		};
		/** A spot on the page as a share of the window's sides. */
		const spot = (x: number, y: number) => {
			const box = node.getBoundingClientRect();
			return {
				x: (x - box.left - box.width / 2) / WINDOW + 0.5,
				y: (y - box.top - box.height / 2) / WINDOW + 0.5
			};
		};
		const middle = () => {
			const all = [...fingers.values()];
			const x = all.reduce((sum, p) => sum + p.x, 0) / all.length;
			const y = all.reduce((sum, p) => sum + p.y, 0) / all.length;
			return { x, y, spread: Math.hypot(all[0].x - x, all[0].y - y) };
		};
		const lift = (event: PointerEvent) => fingers.delete(event.pointerId);
		const stop = [
			on(node, 'pointerdown', (event) => {
				if (event.button !== 0 || fingers.size > 1) return;
				node.setPointerCapture(event.pointerId);
				fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
			}),
			on(node, 'pointermove', (event) => {
				if (!fingers.has(event.pointerId)) return;
				const before = middle();
				fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
				const now = middle();
				crop((c, of) => {
					const k = c.size / WINDOW;
					const next = moved(c, of, (before.x - now.x) * k, (before.y - now.y) * k);
					return fingers.size < 2 || before.spread < 1
						? next
						: closer(next, of, now.spread / before.spread, spot(now.x, now.y));
				});
			}),
			on(node, 'pointerup', lift),
			on(node, 'pointercancel', lift),
			on(
				node,
				'wheel',
				(event) => {
					event.preventDefault();
					const times = Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.06 : 0.002));
					crop((c, of) => closer(c, of, times, spot(event.clientX, event.clientY)));
				},
				{ passive: false }
			),
			on(node, 'keydown', (event) => {
				const way = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[
					event.key
				];
				if (way) crop((c, of) => moved(c, of, (way[0] * c.size) / 25, (way[1] * c.size) / 25));
				else if (event.key === '+' || event.key === '=') crop((c, of) => closer(c, of, 1.15));
				else if (event.key === '-') crop((c, of) => closer(c, of, 1 / 1.15));
				else return;
				event.preventDefault();
			})
		];
		return () => {
			fingers.clear();
			stop.forEach((end) => end());
		};
	}
</script>

<svelte:document onpaste={paste} />
<!-- A file dropped beside the dialog would replace the whole page. -->
<svelte:window
	ondragover={(e) => who !== null && e.preventDefault()}
	ondrop={(e) => who !== null && !e.defaultPrevented && e.preventDefault()}
/>

<Dialog
	bind:open={() => who !== null, (open) => !open && (who = null)}
	title={known.email === me.id ? 'Your profile' : known.name || known.email}
	width={460}
	{mayClose}
>
	<form
		onsubmit={(e) => {
			e.preventDefault();
			void save();
		}}
	>
		<div
			class={['picture', { over }]}
			role="group"
			aria-label="Picture"
			ondragenter={(e) => e.dataTransfer && (over = true)}
			ondragover={(e) => e.preventDefault()}
			ondragleave={(e) => {
				if (!e.currentTarget.contains(e.relatedTarget as Node | null)) over = false;
			}}
			ondrop={drop}
		>
			{#if typeof picture === 'object'}
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					class="stage"
					{@attach stage}
					style:--window="{WINDOW}px"
					tabindex="0"
					role="application"
					aria-label="Your picture. Drag it, or use the arrow keys, to choose what stays in the circle"
				>
					<canvas></canvas>
					<div class="ring"></div>
				</div>
			{:else}
				<button type="button" class="choose" onclick={() => chooser?.click()}>
					<Avatar
						id={known.email}
						name={name.trim() || known.email}
						picture={picture === 'kept' ? old : undefined}
						size={104}
					/>
					<span>
						<b>
							{#if getting}
								Getting the picture…
							{:else if touch.current}
								Choose a picture
							{:else}
								Drop a picture here, or click to choose one
							{/if}
						</b>
						<small>You can also paste one, or its address</small>
					</span>
				</button>
			{/if}
		</div>
		<input
			bind:this={chooser}
			type="file"
			accept="image/*"
			hidden
			onchange={(e) => {
				const file = pick(e.currentTarget.files!);
				if (file) void take(file);
				e.currentTarget.value = '';
			}}
		/>

		{#if typeof picture === 'object'}
			{@const { image, crop } = picture}
			<div class="zoom">
				<IconMinus aria-hidden="true" />
				<input
					type="range"
					min="0"
					max="1"
					step="any"
					aria-label="How close"
					value={zoomOf(crop, image)}
					oninput={(e) =>
						(picture = { image, crop: atZoom(crop, image, e.currentTarget.valueAsNumber) })}
				/>
				<IconPlus aria-hidden="true" />
			</div>
			<div class="ways">
				<Button variant="quiet" icon={IconImage} onclick={() => chooser?.click()}>
					Choose another
				</Button>
				<Button variant="quiet" onclick={() => show('kept')}>
					{old ? 'Keep the old one' : 'Use none'}
				</Button>
			</div>
		{:else}
			<div class="address">
				<Input
					id="{id}-address"
					label="Address of a picture"
					placeholder="https://"
					inputmode="url"
					bind:value={address}
					error={badAddress}
					oninput={() => (badAddress = undefined)}
					onkeydown={(e) => {
						if (e.key !== 'Enter') return;
						e.preventDefault();
						void get(address);
					}}
				/>
				<Button disabled={getting || !address.trim()} onclick={() => get(address)}>Get it</Button>
			</div>
			{#if old}
				<div class="ways">
					{#if picture === 'kept'}
						<Button variant="quiet" icon={IconTrash} onclick={() => show('none')}>
							Remove the picture
						</Button>
					{:else}
						<Button variant="quiet" onclick={() => show('kept')}>Bring the picture back</Button>
					{/if}
				</div>
			{/if}
		{/if}

		<Input label="Name" maxlength={MAX_NAME} placeholder={known.email} bind:value={name} />
		<Logins {crowd} person={known} {onchanged} />

		{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
		<div class="actions">
			<Button variant="quiet" disabled={saving} onclick={close}>Cancel</Button>
			<Button variant="primary" type="submit" disabled={saving || getting}>
				{saving ? 'Saving…' : 'Save'}
			</Button>
		</div>
	</form>
</Dialog>

<Confirm
	bind:open={leaving}
	title="Throw away your changes?"
	action="Throw away"
	cancel="Go on editing"
	danger
	onconfirm={() => void (who = null)}
>
	<p>Nothing has been saved yet.</p>
</Confirm>

{#snippet preview()}
	<div style="display: flex; gap: 8px">
		{#each DEMO_PROFILES as { email: one } (one)}
			<Button onclick={() => (sample.who = one)}>{one}</Button>
		{/each}
	</div>
	<Self crowd={demoCrowd()} bind:who={sample.who} />
{/snippet}

<style>
	form {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
	}

	.picture {
		position: relative;
		display: grid;
		block-size: 236px;
		overflow: hidden;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}

	.choose {
		display: grid;
		place-items: center;
		align-content: center;
		gap: 14px;
		padding: 12px;
		border: 1.5px dashed var(--border-strong);
		border-radius: var(--r-md);
		text-align: center;
	}

	.choose span {
		display: grid;
		gap: 2px;
	}

	b {
		color: var(--text);
		font: var(--type-ui-strong);
	}

	small {
		font: var(--type-meta);
	}

	@media (hover: hover) {
		.choose:hover {
			border-color: var(--text);
		}
	}

	.choose:focus-visible,
	.stage:focus-visible {
		outline-offset: -2px;
	}

	.over::after {
		position: absolute;
		inset: 0;
		border: 3px solid var(--accent);
		border-radius: inherit;
		background: color-mix(in srgb, var(--accent) 14%, transparent);
		content: '';
		pointer-events: none;
	}

	.stage {
		position: relative;
		min-block-size: 0;
		border-radius: inherit;
		cursor: grab;
		touch-action: none;
	}

	canvas {
		display: block;
		inline-size: 100%;
		block-size: 100%;
	}

	.stage:active {
		cursor: grabbing;
	}

	/* Everything but the circle that stays, darkened. */
	.ring {
		position: absolute;
		inset: 0;
		margin: auto;
		inline-size: var(--window);
		block-size: var(--window);
		border-radius: 50%;
		box-shadow:
			0 0 0 2px #fff,
			0 0 0 400px #000000a6;
		pointer-events: none;
	}

	.zoom {
		display: flex;
		align-items: center;
		gap: 12px;
		padding-inline: 4px;
	}

	.zoom input {
		flex: 1;
		min-inline-size: 0;
	}

	.zoom :global(svg) {
		flex: none;
		inline-size: 20px;
		block-size: 20px;
	}

	.ways {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin: -8px 0 0 -8px;
	}

	.address {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: start;
		gap: 8px;
	}

	.address > :global(button) {
		min-block-size: 40px;
		margin-block-start: 21px;
	}

	.problem {
		color: var(--danger);
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		margin-block-start: 4px;
	}
</style>
