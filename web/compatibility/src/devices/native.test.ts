import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { LINE, MARKERS } from '../page/contract.ts';
import { findMarkers, look, markersGone, marksStayed } from './picture/markers.ts';
import { holdsStill, leftItsPlace, notDrawnYet, panFor, redrawPartlySeen, resizedMeanwhile, stillAfterKeyboard, untilDrawn, wentWithPage, type Placed } from './native.ts';

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** A screenshot: a background, then rectangles drawn in order. */
function picture(width: number, height: number, shapes: Array<{ x: number; y: number; w: number; h: number; colour: string }>, background = '#f5f5f5') {
	const png = new PNG({ width, height });
	const fill = (x0: number, y0: number, w: number, h: number, colour: string) => {
		const pixel = Buffer.from([...rgb(colour), 255]);
		const [left, right] = [Math.max(0, x0), Math.min(width, x0 + w)];
		if (left < right) for (let y = Math.max(0, y0); y < Math.min(height, y0 + h); y++) png.data.fill(pixel, 4 * (y * width + left), 4 * (y * width + right));
	};
	fill(0, 0, width, height, background);
	for (const s of shapes) fill(s.x, s.y, s.w, s.h, s.colour);
	// Hardly packed: most of these tests' time went into it.
	return png;
}

/** The three markers as `paint` draws them on a control: 10×6 CSS px at 3× pixel ratio. */
function markers(cx: number, top: number, bottom: number, dpr = 3) {
	const w = 10 * dpr,
		h = 6 * dpr;
	return [
		{ x: cx - w / 2, y: top - h / 2, w, h, colour: MARKERS[0] },
		{ x: cx - w / 2, y: (top + bottom) / 2 - h / 2, w, h, colour: MARKERS[1] },
		{ x: cx - w / 2, y: bottom - h / 2, w, h, colour: MARKERS[2] }
	];
}

const control = (x: number, y: number, w: number, h: number) => ({ x, y, w, h, colour: '#1565c0' });

test('finds one set of markers and taps its middle', () => {
	const png = picture(1080, 2340, [control(100, 1000, 600, 150), ...markers(400, 1012, 1138)]);
	assert.deepEqual(findMarkers(png), { kind: 'found', at: { x: 400, y: 1075 } });
});

test('finds markers at a fractional pixel ratio, with blended edges', () => {
	const shapes = [control(100, 500, 400, 120), ...markers(300, 510, 610, 2.625)].map((s) => ({
		...s,
		x: Math.round(s.x),
		y: Math.round(s.y),
		w: Math.round(s.w),
		h: Math.round(s.h)
	}));
	// A ring around each marker, halfway between its colour and the control's.
	const rings = shapes.slice(1).map((s) => {
		const [r, g, b] = rgb(s.colour).map((c, i) => Math.round((c + rgb('#1565c0')[i]) / 2));
		return { x: s.x - 1, y: s.y - 1, w: s.w + 2, h: s.h + 2, colour: '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('') };
	});
	const png = picture(720, 1280, [shapes[0], ...rings, ...shapes.slice(1)]);
	const result = findMarkers(png);
	assert.ok(result.kind === 'found', JSON.stringify(result));
	assert.ok(Math.abs(result.at.x - 300) <= 1 && Math.abs(result.at.y - 560) <= 1);
});

test('missing: no marker anywhere, with the screen size for the message', () => {
	const png = picture(720, 1280, [control(100, 500, 400, 120)]);
	assert.deepEqual(findMarkers(png), { kind: 'missing', screen: { width: 720, height: 1280 } });
});

test('a screenshot without the marks is of the page as it is now only where it shows the line drawn with them', () => {
	const shapes = [control(100, 500, 400, 120)];
	const line = { x: 0, y: 0, w: 6, h: 1280, colour: LINE };
	assert.equal(look(picture(720, 1280, shapes)).current, false, 'neither the marks nor the line: the picture before');
	const hidden = look(picture(720, 1280, [...shapes, line]));
	assert.deepEqual(hidden, { markers: { kind: 'missing', screen: { width: 720, height: 1280 } }, current: true }, 'the line alone: the control is hidden');
	// What lies over most of the line (the keyboard, a sheet) leaves enough of it; a bit of its colour is no line.
	assert.equal(look(picture(720, 1280, [line, { x: 0, y: 60, w: 720, h: 1220, colour: '#222222' }])).current, true);
	assert.equal(look(picture(720, 1280, [{ x: 40, y: 40, w: 20, h: 20, colour: LINE }])).current, false);
	// Any mark was drawn in the same frame, and the line is no mark.
	assert.equal(look(picture(720, 1280, [...shapes, ...markers(300, 510, 610).slice(0, 1)])).current, true);
	assert.equal(markersGone(picture(720, 1280, [line])), true);
});

test('a control a pan away in a zoomed page is panned to, one shown or in a page not zoomed is not', () => {
	// The side bar's "Servizi" in Firefox's desktop site on an unfolded foldable: 846 of 980 px shown, from 134,93.
	const visual = { offsetLeft: 134, offsetTop: 93, width: 846, height: 588, scale: 1 };
	const viewport = { innerWidth: 980, innerHeight: 681, devicePixelRatio: 2.61, visual, scrollX: 0, scrollY: 0 };
	const box = (x: number, y: number, width = 60, height = 48) => ({ rect: { x, y, width, height }, viewport });
	assert.deepEqual(panFor(box(8, 308)), { x: -134, y: 0 });
	assert.deepEqual(panFor(box(300, 20)), { x: 0, y: -81 });
	assert.equal(panFor(box(300, 308)), null, 'whole on the screen');
	assert.deepEqual(panFor({ ...box(900, 308), viewport: { ...viewport, visual: { ...visual, offsetLeft: 0 } } }), { x: 122, y: 0 });
	// A keyboard, or a control further down a page: nothing to pan.
	assert.equal(panFor({ ...box(8, 600), viewport: { ...viewport, visual: { offsetLeft: 0, offsetTop: 0, width: 980, height: 400, scale: 1 } } }), null);
});

test('covered: the bottom marker under a bar', () => {
	// A bottom bar over the lower half of the blue marker.
	const png = picture(1080, 2340, [control(100, 2100, 600, 150), ...markers(400, 2112, 2238), { x: 0, y: 2238, w: 1080, h: 102, colour: '#202124' }]);
	const result = findMarkers(png);
	assert.equal(result.kind === 'covered' && result.seen, 3);
});

test("found under the soft shadow of the browser's toolbar, not under a layer that dims the page", () => {
	const marks = [control(900, 18, 132, 132), ...markers(966, 30, 138)];
	/** The picture with the light each row has left, by its distance from the top. */
	const dimmed = (light: (y: number) => number) => {
		const png = picture(1080, 600, marks);
		for (let i = 0; i < png.data.length; i++) if (i % 4 < 3) png.data[i] = Math.round(png.data[i] * light(Math.floor(i / 4 / 1080)));
		return png;
	};
	// 223 of 255 at the toolbar, 234 ten points down, none left at thirty (3 pixels a point).
	assert.deepEqual(findMarkers(dimmed((y) => Math.min(1, 0.875 + 0.0014 * y))), { kind: 'found', at: { x: 966, y: 84 } });
	assert.ok(findMarkers(dimmed(() => 0.8)).kind === 'missing');
});

test('covered: only some colours seen', () => {
	const png = picture(1080, 2340, markers(400, 1012, 1138).slice(0, 2));
	assert.deepEqual(findMarkers(png), { kind: 'covered', seen: 2 });
});

test('covered: markers out of order are not a set', () => {
	const [top, mid, bottom] = markers(400, 1012, 1138);
	const png = picture(1080, 2340, [{ ...top, y: bottom.y }, mid, { ...bottom, y: top.y }]);
	assert.ok(findMarkers(png).kind === 'covered');
});

test('covered: markers not in one column are not a set', () => {
	const [top, mid, bottom] = markers(400, 1012, 1138);
	const png = picture(1080, 2340, [top, { ...mid, x: mid.x + 120 }, bottom]);
	assert.ok(findMarkers(png).kind === 'covered');
});

test('ambiguous: two copies of the control, without a prediction', () => {
	const png = picture(1080, 2340, [...markers(300, 600, 700), ...markers(300, 1600, 1700)]);
	assert.deepEqual(findMarkers(png), { kind: 'ambiguous', count: 2 });
});

test('the prediction picks the copy where the control should be', () => {
	const png = picture(1080, 2340, [...markers(300, 600, 700), ...markers(300, 1600, 1700)]);
	assert.deepEqual(findMarkers(png, { at: { x: 310, y: 1640 }, radius: 120 }), { kind: 'found', at: { x: 300, y: 1650 } });
});

test('a near miss: a wrong prediction falls back to the whole screen', () => {
	const png = picture(1080, 2340, markers(800, 300, 400));
	assert.deepEqual(findMarkers(png, { at: { x: 200, y: 1800 }, radius: 100 }), { kind: 'found', at: { x: 800, y: 350 } });
});

test('a prediction that cuts the set in half still finds it on the whole screen', () => {
	const png = picture(1080, 2340, markers(500, 900, 1100));
	assert.deepEqual(findMarkers(png, { at: { x: 500, y: 920 }, radius: 60 }), { kind: 'found', at: { x: 500, y: 1000 } });
});

test('a prediction outside the screen is harmless', () => {
	const png = picture(720, 1280, markers(360, 600, 680));
	assert.deepEqual(findMarkers(png, { at: { x: -500, y: 5000 }, radius: 40 }), { kind: 'found', at: { x: 360, y: 640 } });
});

test('markersGone: true with no marker colour on screen, false with any one left', () => {
	assert.equal(markersGone(picture(720, 1280, [control(100, 500, 400, 120)])), true);
	assert.equal(markersGone(picture(720, 1280, [{ x: 10, y: 10, w: 1, h: 1, colour: MARKERS[2] }])), false);
});

test('a colour near a marker\'s is one within 20 of each channel, and none further off', () => {
	const square = (off: number) => {
		const near = rgb(MARKERS[1]).map((c) => (c > 127 ? c : c + off));
		return picture(720, 1280, [{ x: 350, y: 880, w: 12, h: 12, colour: '#' + near.map((c) => c.toString(16).padStart(2, '0')).join('') }]);
	};
	assert.equal(markersGone(square(18)), false, 'an edge blended with what is around it');
	assert.equal(markersGone(square(30)), true, 'a colour of the page\'s own');
});

test('markersGone near the set looks only there', () => {
	// A marker colour far away (the app's own, or a copy of the control) does not count ...
	const png = picture(720, 1280, [{ x: 10, y: 10, w: 4, h: 4, colour: MARKERS[0] }]);
	assert.equal(markersGone(png, { at: { x: 360, y: 900 }, radius: 100 }), true);
	// ... one left where the set was does.
	assert.equal(markersGone(picture(720, 1280, [{ x: 350, y: 880, w: 4, h: 4, colour: MARKERS[1] }]), { at: { x: 360, y: 900 }, radius: 100 }), false);
});

test("after a press: any trace of a mark where the control was, a whole one anywhere, not the rim of Safari's glass", () => {
	const near = { at: { x: 585, y: 917 }, radius: 65 };
	const crimson = { x: 123, y: 1266, w: 924, h: 131, colour: '#a30031' };
	/** The address pill's rim over the button, 2 pixels wide, in a colour that passes for the magenta mark's. */
	const pill = (x: number, y: number, w: number, h: number) => {
		const at = (x: number, y: number, w: number, h: number) => ({ x, y, w, h, colour: '#f50fa0' });
		return [at(x + 40, y, w - 80, 2), at(x + 40, y + h - 2, w - 80, 2), at(x, y + 40, 2, h - 80), at(x + w - 2, y + 40, 2, h - 80), at(x + 12, y + 12, 3, 3)];
	};
	const rim = [crimson, ...pill(457, 1267, 256, 94)];
	assert.equal(markersGone(picture(1170, 2532, rim)), false, 'the rim has a mark\u2019s colour');
	assert.equal(marksStayed(picture(1170, 2532, rim), near), false);
	assert.equal(marksStayed(picture(1170, 2532, [crimson]), near), false);
	// Left where it was, be it one pixel; the whole set; and one mark alone where the page scrolled it to.
	assert.equal(marksStayed(picture(1170, 2532, [...rim, { x: 585, y: 930, w: 1, h: 1, colour: MARKERS[2] }]), near), true);
	assert.equal(marksStayed(picture(1170, 2532, [...rim, ...markers(585, 864, 970)]), near), true);
	for (const mark of markers(585, 264, 370)) assert.equal(marksStayed(picture(1170, 2532, [...rim, mark]), near), true);
	// Half of one, the rest under a bar.
	const [first] = markers(585, 264, 370);
	assert.equal(marksStayed(picture(1170, 2532, [{ ...first!, h: first!.h / 2 }]), near), true);
});

test('a control is sought again only when it left its place: a hidden one fails', () => {
	const marked = { x: 16, y: 190, width: 288, height: 44 };
	assert.equal(leftItsPlace(marked, { ...marked }), false, 'hidden where it stands');
	assert.equal(leftItsPlace(marked, { ...marked, y: 190.6 }), false, 'the same place, a fraction of a pixel off');
	assert.equal(leftItsPlace(marked, undefined), false, 'taken off the page');
	assert.equal(leftItsPlace(marked, { ...marked, y: 1260 }), true, 'pushed down by a list that came in above it');
});

test('a control went with the page only when the scroll moved it, by as much', () => {
	const at = (y: number, scrollY: number, x = 17) => ({
		rect: { x, y, width: 460, height: 52 },
		viewport: { innerWidth: 494, innerHeight: 249, devicePixelRatio: 2, visual: { offsetLeft: 0, offsetTop: 0, width: 494, height: 249, scale: 1 }, scrollX: 0, scrollY }
	});
	assert.equal(wentWithPage(at(181, 72), at(231, 22.2)), true, 'thrown back from 72 to 22 (Firefox 115, a phone on its side)');
	assert.equal(wentWithPage(at(181, 72), at(231, 72)), false, 'pushed down in a page that stood still');
	assert.equal(wentWithPage(at(181, 72), at(281, 22)), false, 'moved by more than the page');
	assert.equal(wentWithPage(at(181, 72), at(181, 22)), false, 'fixed: it did not move');
	assert.equal(wentWithPage(at(181, 72), at(231, 22, 40)), false, 'moved across as well');
});

test('a control is sought again only once it and the window hold still in two looks', async () => {
	const at = (y: number, high: number) =>
		({ rect: { x: 20, y, width: 80, height: 40 }, viewport: { innerHeight: high, visual: { offsetTop: 0, height: high } } }) as unknown as Placed;
	const watch = async (looks: (Placed | null)[]) => {
		let now = 0;
		let seen = 0;
		const still = await holdsStill(
			async () => looks[Math.min(seen++, looks.length - 1)] ?? null,
			async (ms) => void (now += ms),
			() => now
		);
		return { still, seen, now };
	};
	assert.deepEqual(await watch([at(500, 540)]), { still: true, seen: 2, now: 600 }, 'still from the start');
	// The keyboard leaves: the control keeps its place, the window grows.
	assert.deepEqual(await watch([at(500, 330), at(500, 480), at(500, 540), at(500, 540)]), { still: true, seen: 4, now: 1800 }, 'the window first');
	assert.equal((await watch([at(500, 540), null])).still, false, 'taken off the page');
	let y = 0;
	const moving = await watch(Array.from({ length: 30 }, () => at((y += 5), 540)));
	assert.equal(moving.still, false, 'never still');
	assert.ok(moving.now >= 5000 && moving.now < 6000, `given up after ${moving.now} ms`);
});

test('a set seen in part is drawn again once, where the control stood still, and what the second picture shows is said', async () => {
	const at = (y: number, x = 20, high = 780) =>
		({ rect: { x, y, width: 600, height: 150 }, viewport: { innerHeight: high, visual: { offsetTop: 0, height: high } } }) as unknown as Placed;
	const button = control(100, 1000, 600, 150);
	const set = markers(400, 1012, 1138);
	// Something of the page's over the top, the middle or the foot of the control: a real cover, there in both pictures.
	const over = (y: number) => ({ x: 0, y, w: 1080, h: 40, colour: '#202124' });
	const covers = { top: over(995), middle: over(1055), foot: over(1120) };
	const second = async (shapes: Parameters<typeof picture>[2], places: (Placed | null)[] = [at(330), at(330)]) => {
		let looks = 0;
		let redrawn = 0;
		const first = findMarkers(picture(1080, 2340, [button, ...set.slice(1)]));
		const again = await redrawPartlySeen(first, at(330), {
			target: async () => places[Math.min(looks++, places.length - 1)] ?? null,
			redraw: async () => (redrawn++, { markers: findMarkers(picture(1080, 2340, shapes)) })
		});
		return { first, again, redrawn };
	};
	// The screen left the top mark off (Firefox, API 31): the second picture shows the whole set, which is taken.
	const stale = await second([button, ...set]);
	assert.deepEqual(stale.first, { kind: 'covered', seen: 2 });
	assert.deepEqual(stale.again?.seen?.markers, { kind: 'found', at: { x: 400, y: 1075 } });
	assert.match(stale.again!.note, /^2 of the 3 marker colours seen; drawn again in a layer of their own: a whole set$/);
	// A real cover over the top, the middle or the foot shows in the second picture too: still no whole set.
	for (const [where, cover] of Object.entries(covers)) {
		const covered = await second([button, ...set, cover]);
		assert.ok(covered.again?.seen && covered.again.seen.markers.kind !== 'found', `${where}: ${JSON.stringify(covered.again)}`);
		assert.match(covered.again!.note, /drawn again in a layer of their own: (partly covered|no marker)/, where);
	}
	// A cover that comes only after the first picture is there in the second: no whole set either.
	const later = await second([button, ...set, covers.middle]);
	assert.ok(later.again?.seen && later.again.seen.markers.kind !== 'found', JSON.stringify(later.again));
	// The control moved before the second picture: not drawn again. Moved during it: the first picture stands.
	const before = await second([button, ...set], [at(380)]);
	assert.equal(before.redrawn, 0);
	assert.equal(before.again?.seen, undefined);
	assert.match(before.again!.note, /not drawn again: the control moved$/);
	const during = await second([button, ...set], [at(330), at(380)]);
	assert.equal(during.redrawn, 1);
	assert.equal(during.again?.seen, undefined, 'the whole set of a control that moved is not taken');
	assert.match(during.again!.note, /the control moved meanwhile: the first picture stands$/);
	const gone = await second([button, ...set], [at(330), null]);
	assert.equal(gone.again?.seen, undefined, 'nor one taken off the page');
	// Moved across only, or the page view moved under it (the window grew): moved all the same.
	assert.equal((await second([button, ...set], [at(330, 40)])).redrawn, 0, 'moved across');
	assert.equal((await second([button, ...set], [at(330, 20, 640)])).redrawn, 0, 'the page view moved');
	assert.equal((await second([button, ...set], [at(330), at(330, 20, 640)])).again?.seen, undefined, 'the page view moved during it');
	// Only a set seen in part is drawn again: a whole one, none at all or two copies are not.
	for (const first of [{ kind: 'found', at: { x: 1, y: 2 } }, { kind: 'missing', screen: { width: 1, height: 1 } }, { kind: 'ambiguous', count: 2 }] as const)
		assert.equal(await redrawPartlySeen(first, at(330), { target: async () => at(330), redraw: async () => assert.fail('drawn again') }), undefined);
});

// The dialog's "Accetta il voto" on android-35-phone-chrome-2, CI run 52878852159: the film shows its marks, no screenshot did.
test('a screenshot without a mark that never changed has the marks drawn again once; a cover is still one', async () => {
	const place = { rect: { x: 40, y: 437, width: 300, height: 44 }, viewport: { innerHeight: 747, visual: { offsetTop: 0, height: 747 } } } as unknown as Placed;
	const missing = { kind: 'missing', screen: { width: 1080, height: 2340 } } as const;
	let redrawn = 0;
	const again = async (then: Parameters<typeof redrawPartlySeen>[0]) =>
		redrawPartlySeen(missing, place, { target: async () => place, redraw: async () => (redrawn++, { markers: then }) }, 11_000);
	const whole = await again({ kind: 'found', at: { x: 540, y: 1600 } });
	assert.deepEqual(whole?.seen?.markers, { kind: 'found', at: { x: 540, y: 1600 } });
	assert.equal(whole!.note, 'no marker, and the same picture for 11 s; drawn again in a layer of their own: a whole set');
	const hidden = await again(missing);
	assert.ok(hidden?.seen && hidden.seen.markers.kind !== 'found');
	assert.match(hidden.note, /: no marker on the 1080×2340 screen/);
	assert.equal(redrawn, 2);
});

test('after the keyboard, a control is looked at until it stood still for 600 ms, and when it last moved is said', async () => {
	const at = (y: number, x = 63) =>
		({ rect: { x, y, width: 120, height: 44 }, viewport: { innerHeight: 575, visual: { offsetTop: 0, height: 575 } } }) as unknown as Placed;
	const watch = async (looks: (Placed | null)[]) => {
		let now = 0;
		let seen = 0;
		return stillAfterKeyboard(
			async () => looks[Math.min(seen++, looks.length - 1)] ?? null,
			async (ms) => void (now += ms),
			() => now
		);
	};
	assert.deepEqual(await watch([at(212)]), { still: true, ms: 600, moved: undefined }, 'still from the start');
	// The PIN dialog: "Avanti" 20 px left and 84 px lower, 400 ms into the wait (Firefox on Android 10).
	assert.deepEqual(await watch([at(212, 83), at(212, 83), at(296), at(296)]), { still: true, ms: 1000, moved: 400 }, 'moved once');
	assert.equal((await watch([at(212), null])).still, false, 'taken off the page');
	// The window grew with the control in its place: the page view moved, which counts as a move too.
	const grown = (high: number) =>
		({ rect: { x: 63, y: 296, width: 120, height: 44 }, viewport: { innerHeight: high, visual: { offsetTop: 0, height: high } } }) as unknown as Placed;
	assert.deepEqual(await watch([grown(330), grown(480), grown(575), grown(575)]), { still: true, ms: 1000, moved: 400 }, 'the window grew');
	let y = 0;
	const moving = await watch(Array.from({ length: 40 }, () => at((y += 5))));
	assert.equal(moving.still, false, 'never still');
	assert.equal(moving.ms, 5000, 'given up after 5 s');
});

test('a window that changed its size and came back is told from one that stood still', () => {
	const at = (resizes?: number) => ({ rect: { x: 20, y: 62, width: 80, height: 40 }, viewport: {}, resizes }) as unknown as Placed;
	assert.equal(resizedMeanwhile(at(3), at(5)), true, 'the keyboard came and went');
	assert.equal(resizedMeanwhile(at(3), at(3)), false);
	assert.equal(resizedMeanwhile(at(), at()), false, 'a page that does not count');
});

test('a control in an open dialog not drawn yet is looked for again, for 5 s at most', async () => {
	const unseen = '1 matching, input "PIN": opacity 0 on dialog.dialog.sm "Scegli un PIN"';
	const watch = async (looks: string[]) => {
		let now = 0;
		let seen = 0;
		const { last, ms } = await untilDrawn(
			{ why: looks[0]! },
			async () => ({ why: looks[Math.min(++seen, looks.length - 1)]! }),
			async (time) => void (now += time),
			() => now
		);
		return { why: last.why, seen, ms };
	};
	assert.deepEqual(await watch([unseen, unseen, unseen, '']), { why: '', seen: 3, ms: 600 }, 'drawn at the third look');
	assert.deepEqual(await watch([unseen]), { why: unseen, seen: 25, ms: 5000 }, 'never drawn: it still fails');
	assert.deepEqual(await watch([unseen, '1 matching, input "PIN": pressable now', '']), { why: '', seen: 2, ms: 400 }, 'drawn between a look and its reason');
	const elsewhere = '1 matching, button "Esci": opacity 0 on div.menu';
	assert.deepEqual(await watch([elsewhere]), { why: elsewhere, seen: 0, ms: 0 }, 'a menu that opened invisible fails at once');
	assert.deepEqual(await watch([unseen, elsewhere]), { why: elsewhere, seen: 1, ms: 200 }, 'another reason ends the looking');
	assert.equal(notDrawnYet('1 matching, button "OK": no box (0x0 at 0,0) in dialog.sm'), false);
});
