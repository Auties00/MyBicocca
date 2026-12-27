const LONGEST_PX = 1600;

/** A smaller JPEG of a photo. Redrawing it also drops what the camera wrote inside, like the place. */
export async function shrink(file: Blob): Promise<{ sha: string; photo: Blob }> {
	const image = await createImageBitmap(file);
	const scale = Math.min(LONGEST_PX / Math.max(image.width, image.height), 1);
	const canvas = new OffscreenCanvas(
		Math.round(image.width * scale),
		Math.round(image.height * scale)
	);
	canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
	image.close();
	const photo = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
	return { sha: await shaOf(photo), photo };
}

/** What the server stores a file under. */
export async function shaOf(file: Blob): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
