// Controls only hover shows, on a touch screen: none may be hidden until a mouse passes over it, since
// a finger never hovers. On phones and tablets as they are; on desktops with a coarse pointer and no
// hover. Every page is looked at.
import { pages } from '../../config/pages.ts';
import { area, scenario } from '../context.ts';
import { apply } from '../settings.ts';
import { visit } from '../steps.ts';

area(() => {
	for (const route of pages)
		scenario(`hover-only controls ${route}`, async (_t, c) => {
			const d = c.device;
			if (!d.info.touch) await apply(d, { pointer: 'coarse' });
			await visit(d, c.site, route);
			const hidden = await d.call('hoverOnly', []);
			if (hidden.length) throw Error(`Shown only under hover: ${hidden.join(', ')}`);
		});
});
