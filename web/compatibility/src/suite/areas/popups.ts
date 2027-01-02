// The popup safety net, after every other scenario: no browser window other than the page's may be
// open (a popup prevention that stopped working, an offer, a second tab). Popups answered over the page
// during the run are named in one warning at the end (the report's summary). Each part of a target has
// scenarios of its own before it, and so asks it too.
import { area, scenario } from '../context.ts';
import { browserHere } from '../define.ts';

area(() => {
	scenario('no window besides the page', async (t, c) => {
		const d = c.device;
		const windows = await d.popups.windows();
		if (windows.length) throw Error(`Windows besides the page: ${windows.join('; ')}`);
		if (c.unprevented.size) t.diagnostic(`Popups answered during the run: ${[...c.unprevented].join('; ')}`);
	}, { needs: { popups: browserHere('cannot list its windows') }, eachPart: true });
});
