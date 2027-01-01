import type { Announced, Aimed, Audience } from '@mybicocca/lab-server/protocol';
import { isAudience, within } from '@mybicocca/lab-server/audience';

const list = new Intl.ListFormat('en-GB');

/** Who an audience is, in the middle of a sentence. */
export const whom = (to: Audience): string =>
	to === 'everyone'
		? 'everyone'
		: to === 'nightly'
			? 'Android nightlies'
			: to === 'release'
				? 'Android releases'
				: `Android ${to}`;

/** The same, also for phones that only Firebase knows how to find. */
export const whomOf = ({ to, condition }: Aimed): string =>
	to ? whom(to) : `the phones that “${condition?.name}” finds`;

/** Under the title of one that is shown. */
export const shownTo = (one: Aimed): string =>
	one.to === 'everyone' ? 'Shown to everyone' : `Shown only to ${whomOf(one)}`;

/** The same for a row of its own. */
export const named = ({ to, condition }: Aimed): string =>
	to === 'everyone' ? 'Everyone' : to ? whom(to) : `“${condition?.name}”`;

/** From the log, where one from before there were audiences says nothing. */
export const whomIn = (detail: string): string => whom(isAudience(detail) ? detail : 'everyone');

/** Whether some phones really get it. */
export const isLive = ({ announcement, behind }: Aimed) => !!announcement?.shown && !behind;

/** All that is shown to anyone now. */
export const live = ({ everyone, others }: Announced): Aimed[] =>
	[everyone, ...others].filter(isLive);

/** Those among `to` who get something else instead, in words; null if there are none. */
export function except({ others }: Announced, to: Audience): string | null {
	const own = others.filter((one) => !one.behind && (one.to ? within(one.to, to) : true));
	if (own.length === 0) return null;
	return list.format(own.map(whomOf));
}

/** `free` is for phones whose own announcement isn't shown, but hides the one for everyone. */
export type Ask = 'show' | 'correct' | 'again' | 'end' | 'free';

export interface Question {
	title: string;
	action: string;
	text: string;
	done: string;
}

/** What to make sure of before something changes for real people. */
export function question(ask: Ask, to: Audience, now: Announced): Question {
	const [all, who] = [to === 'everyone', whom(to)];
	const others = ask === 'end' || ask === 'free' ? null : except(now, to);
	const parts = {
		show: [
			'Open Android apps show it at once, and the others when someone opens them, some only after an hour.',
			all && 'The web app shows it the next time it is opened.',
			`${all ? 'Everyone sees' : 'They see'} it until they press OK.`,
			!all && "Meanwhile they don't see the one for everyone, not even after they press OK."
		],
		correct: ["Whoever hasn't pressed OK yet sees the new text. The others won't see it again."],
		again: ['It also comes back for those who already pressed OK.'],
		end: [
			"Whoever hasn't opened the app since won't see it any more.",
			!all && 'They get the one for everyone again, if there is one.'
		],
		free: ['They see nothing now. After this they get the one for everyone, whenever there is one.']
	}[ask];
	const words = {
		show: [`Show this to ${who}?`, `Show it to ${who}`, `It is shown to ${who} now.`],
		correct: [`Change the text for ${who}?`, 'Change the text', `The text for ${who} is changed.`],
		again: [`Show it to ${who} again?`, 'Show it again', `It is shown to ${who} again.`],
		end: [`Stop showing it to ${who}?`, 'Stop showing it', `It isn't shown to ${who} any more.`],
		free: [
			`Let ${who} see the one for everyone?`,
			'Let them see it',
			`${who} get the one for everyone now.`
		]
	}[ask];
	const [title, action, done] = words;
	const text = [...parts, others && `Not for ${others}: they have their own.`].filter(Boolean);
	return { title, action, done, text: text.join(' ') };
}
