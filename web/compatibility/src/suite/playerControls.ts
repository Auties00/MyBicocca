import { NotPressable, PressCovered, type Device } from '../devices/device.ts';
import { messageOf } from '../errors.ts';
import { onceFree } from './press.ts';
import { until } from './wait.ts';

/**
 * Presses a control of the player's, whose controls step aside after 3 s of playing: at once `pointer-events:
 * none` while still fading, so a press at a control meets the picture (`.surface`) instead (Chrome 159, turned,
 * CI run 51880505847, "meets div.surface"). They can go between the search for the control and the press, so
 * the press is made, and where it fails for just that, with the picture under the control now, one real tap on
 * the picture's upper middle, where no control stands, brings the controls back fresh, as a person does, and the
 * press is made again: two rounds at most, each said in the report with how long it took. Only the picture is
 * tapped away: anything else over the control fails the press as it is. Never a click from the page.
 */
export async function pressShowing(t: { diagnostic(message: string): void }, d: Device, css: string): Promise<void> {
	const stepped = (error: unknown) => {
		if (error instanceof PressCovered) return error.by.startsWith('div.surface');
		if (error instanceof NotPressable) return error.unseen.includes('pointer-events none');
		// By its words, until every device throws the classes.
		return /meets div\.surface|pointer-events none/.test(messageOf(error));
	};
	for (let round = 0; ; round++) {
		const started = Date.now();
		if ((await d.call('pressMeets', [css], { again: true })) === 'picture') {
			const view = await d.call('viewport', []);
			const bars = (await d.bars?.measure().catch(() => undefined)) ?? { top: 0, bottom: 0 };
			const at = { x: Math.round((view.innerWidth / 2) * view.devicePixelRatio), y: Math.round(bars.top + view.innerHeight * 0.25 * view.devicePixelRatio) };
			await d.swipe(at, at, 60);
			await until(() => d.call('pressMeets', [css], { again: true }), (meets) => meets === 'control', `${css} to take a press after a tap on the picture`, 5000);
			t.diagnostic(`${css}: the player's controls had stepped aside; one tap on the picture brought them back`);
		}
		try {
			await onceFree(() => d.press({ css }));
			if (round > 0) t.diagnostic(`${css}: pressed in round ${round + 1}, ${Date.now() - started} ms after it began`);
			return;
		} catch (error) {
			if (round >= 1 || !stepped(error) || (await d.call('pressMeets', [css], { again: true })) !== 'picture') throw error;
			t.diagnostic(`${css}: the controls stepped aside during the press (${Date.now() - started} ms after it began): once more`);
		}
	}
}
