// A page that leaves itself a moment after its start, as the network scenarios ask, may be gone again before
// the driver has seen where its call to open it came: the call then fails with the document unloaded (Safari
// 27.2 on macOS, CI runs 52150353281 at 160 ms and 52489105110 at 80 ms). Where the browser stands at the
// address the page leaves to, it came and left as asked, and that is said in the report; any other failure
// of the call, or one with the browser anywhere else, stays the call's.
import type { Device } from '../devices/device.ts';
import { messageOf } from '../errors.ts';
import { noteInReport } from './context.ts';

/** How every device's driver says that the page went while a call into it was under way. */
export const UNLOADED = 'The document unloaded during ';

/** Opens `page`, which leaves itself for `away`: the address the browser stands at decides a failed call. */
export async function openLeaving(d: Pick<Device, 'call'>, page: string, away: string, note: (line: string) => void = noteInReport) {
	try {
		await d.call('go', [page]);
	} catch (error) {
		if (!messageOf(error).startsWith(UNLOADED)) throw error;
		const at: string = await d.call('url', [], { again: true });
		if (at !== away) throw error;
		note(`${page} left itself before the driver saw its call to open it come (${messageOf(error)}); the browser stood at ${away}, as asked`);
	}
}
