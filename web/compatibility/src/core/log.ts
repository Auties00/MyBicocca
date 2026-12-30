// What the suite says while it runs: on GitHub as its own notices and groups, elsewhere as plain lines.
import * as actions from '@actions/core';

export interface Note {
	/** What a list of notices shows of it. */
	title?: string;
	/** Where in the repository. */
	file?: string;
	line?: number;
}

const onGitHub = () => process.env.GITHUB_ACTIONS === 'true';

const say = (level: 'notice' | 'warning' | 'error') => (text: string, note: Note = {}) => {
	const { title, file, line } = note;
	if (onGitHub()) actions[level](text, { ...(title ? { title } : {}), ...(file ? { file } : {}), ...(line ? { startLine: line } : {}) });
	else (level === 'notice' ? console.log : level === 'warning' ? console.warn : console.error)(title ? `${title}: ${text}` : text);
};

export const log = {
	info: (text: string) => console.log(text),
	/** Shown on GitHub only where a run is started again with debug logging. */
	debug: (text: string) => {
		if (onGitHub()) actions.debug(text);
	},
	notice: say('notice'),
	warning: say('warning'),
	error: say('error'),
	/** What the work says, folded under a name. */
	group: async <T>(name: string, work: () => Promise<T>): Promise<T> => {
		if (onGitHub()) return actions.group(name, work);
		console.log(name);
		return work();
	}
};
