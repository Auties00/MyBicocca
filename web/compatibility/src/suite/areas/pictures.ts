// Pictures of every page, for the visual gate: at a phone's size and a desktop's (Safari: a tablet's
// and a desktop's), written to `pictures/` next to the configuration's ctrf.json as `<page>-<w>x<h>.png`.
// The publish module compares them with main's approved baselines. Only targets with `pictures: true`
// take them (one per engine). A picture must show the page drawn (drawn.ts): a few of the lines of text
// in view have something drawn in it; a blank one is written all the same and fails the scenario.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pages } from '../../config/pages.ts';
import { area, scenario, skip } from '../context.ts';
import { boxes, DESKTOP, pictureName, resize } from '../boxes.ts';
import { drawnPicture, viewportLook } from '../drawn.ts';
import { settled, visit } from '../steps.ts';

area((c) => {
	if (c.target.kind !== 'desktop' || !c.target.pictures) return;
	for (const route of pages)
		scenario(`picture ${route}`, async (t, c) => {
			const d = c.device;
			const sizes = boxes(d);
			const wanted = [sizes[0], DESKTOP].filter((box, i, all) => box && sizes.includes(box) && all.indexOf(box) === i);
			if (!wanted.length) skip('This browser has no window to picture the pages at');
			const folder = join(c.results, 'pictures');
			await mkdir(folder, { recursive: true });
			await resize(d, wanted[0]!);
			await visit(d, c.site, route);
			for (const box of wanted) {
				await resize(d, box!);
				await settled(d);
				// What animates in after a resize (a sheet, a fade) comes to rest, after two frames at least
				// (a transition that starts a frame late is running by then); endless ones (a spinner) are
				// not waited for. A picture taken with the page still moving says so.
				const rest = await d.call('still', []);
				if (rest !== true) t.diagnostic(`${pictureName(route, box!)}: taken with the page ${rest}`);
				const file = join(folder, pictureName(route, box!));
				const { png, note } = await drawnPicture(pictureName(route, box!), () => viewportLook(d, true), (blank) => writeFile(file, blank));
				if (note) t.diagnostic(note);
				await writeFile(file, png);
			}
		});
});
