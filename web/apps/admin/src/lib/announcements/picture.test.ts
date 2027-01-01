import { expect, test } from 'vitest';
import { fitted, inEditor, sized } from './picture.ts';

test('a picture gets as big as allowed, keeps its shape and is never made bigger', () => {
	expect(fitted(4000, 3000)).toEqual([1600, 1200]);
	expect(fitted(900, 3200)).toEqual([450, 1600]);
	expect(fitted(640, 480)).toEqual([640, 480]);
	expect(fitted(20_000, 3)).toEqual([1600, 1]);
});

test('pasted images of other sites are not taken', () => {
	const ours = `https://lab-api.example.org/announcement/images/${'ab'.repeat(32)}`;
	expect(inEditor(ours)).toBe(ours);
	expect(inEditor('https://evil.example/a.png')).toBeNull();
	expect(inEditor('data:image/png;base64,AAAA')).toBeNull();
});

test('styles get to know how wide an image is, and texts that look like one stay', () => {
	const text = '<p>a width="3" b</p>';
	const image = (more: string) =>
		`<img src="a" alt="x width=&quot;5&quot;"${more} width="9" height="4">`;
	expect(sized(text + image('') + image(''))).toBe(
		text + image(' style="--width: 9"') + image(' style="--width: 9"')
	);
});
