// Whether a lesson that does not play is the app's or the device's. Where the player has given up, a bare clip
// of the stream's own encoding (page/video.ts) is played beside it, and then on a page without a player opened
// afresh: a phone has few video decoders, shared by all, and a player the app keeps (or one more at each retry)
// could take them all and make the clip fail beside it. Only where the clip fails to decode there too (media
// error 3) is the device the cause, and the scenario skipped with that reason, once what needs no playing
// picture has been checked. The clip is the only ground: the player's own element may hold no error by the time
// the page is asked (hls.js resets it as it reattaches after a first media error: "media error none" in CI run
// 51882475378, where a reading 20 s later had found 3). A player that gave up for the network or its source
// (media error 2 or 4), or a clip that plays, makes the failure the app's. One case is left to the device all the
// same: a player that gave up for a failed request, its element holding no error, on a device that decodes
// nothing; there no lesson can be judged, and every other device judges that request. Firefox 162 on the
// Android 17 emulator decodes neither (CI run 51878486519); Firefox 122 on API 32 plays both.

/** What the player shows where it has given up (page/video.ts `playerFailed`). */
export interface PlayerFailed {
	text: string;
	code: number | null;
	message: string;
}

/** What a bare video element did with the clip (page/video.ts `decodesClip`). */
export interface Clip {
	decoded: boolean;
	code: number | null;
	message: string;
	events: string[];
}

/** MediaError.MEDIA_ERR_DECODE. */
const DECODE = 3;

const said = (code: number | null, message: string) => `media error ${code ?? 'none'}${message ? ` "${message}"` : ''}`;

/**
 * The verdict where a step on the lesson failed: nothing where the player has not given up (the step's own
 * failure stands), `skip` where the bare clip fails to decode on a page without a player too, `ours` otherwise.
 * The clip is asked for unless the player's own error names the network or the source; `beside` is the clip
 * beside the player, `away` on a page without one.
 */
export function videoVerdict(failed: PlayerFailed | null, beside?: Clip, away?: Clip): { skip: string } | { ours: string } | undefined {
	if (!failed) return undefined;
	const player = `the player gave up ("${failed.text}", ${said(failed.code, failed.message)})`;
	if (failed.code !== null && failed.code !== DECODE) return { ours: `${player}: not a decode error, so the device is not the cause` };
	if (!away) return { ours: `${player}, and the bare clip of its encoding was not tried on a page without a player` };
	const there = (clip: Clip | undefined) => (clip ? (clip.decoded ? 'decodes' : said(clip.code, clip.message)) : 'not tried');
	if (away.decoded)
		return { ours: `${player}, though a bare clip of the stream's own encoding decodes here on a page without a player (beside the player: ${there(beside)})` };
	if (away.code !== DECODE)
		return { ours: `${player}; the bare clip failed too, but not with a decode error (${said(away.code, away.message)}; ${away.events.join(', ')})` };
	return {
		skip: `Video can't play here: the device decodes no bare clip of the lessons' encoding (H.264 Constrained Baseline, AAC-LC), on a page without a player: ${said(away.code, away.message)} (beside the player: ${there(beside)}); ${player}`
	};
}
