// A screenshot as the device gives it to itself (frame.ts), of pixels a test made.
import { PNG } from 'pngjs';
import type { Picture } from '../../picture/picture.ts';
import type { Frame } from '../frame.ts';

export const shot = (picture: Picture, scale = 1): Pick<Frame, 'size' | 'scale' | 'picture' | 'png'> => ({
	size: { width: picture.width, height: picture.height },
	scale,
	picture: () => Promise.resolve(picture),
	png: () => {
		const png = new PNG({ width: picture.width, height: picture.height });
		picture.data.copy(png.data);
		return Promise.resolve(PNG.sync.write(png));
	}
});
