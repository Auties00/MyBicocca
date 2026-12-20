// The GitHub-hosted runners the matrix may use, the slots it may take, and the seed that picks each
// target's settings from its id.

/** The GitHub-hosted runners the matrix may use, and the system group each belongs to. */
export const RUNNERS = {
	'ubuntu-22.04': 'linux',
	'ubuntu-24.04': 'linux',
	'ubuntu-26.04': 'linux',
	'windows-2022': 'windows',
	'windows-2025': 'windows',
	'windows-11-arm': 'windows',
	'macos-15': 'macos',
	'macos-26': 'macos',
	'xcode-27': 'macos'
} as const;
export type Runner = keyof typeof RUNNERS;
export type Group = (typeof RUNNERS)[Runner];
export const GROUPS: readonly Group[] = ['linux', 'windows', 'macos'];

/**
 * GitHub's free plan: 20 jobs at once across the account, of which 5 on macOS. One is kept free for
 * the jobs around the matrix (build, gate, report), so the matrix takes 19.
 */
export const SLOTS = { total: 20, reserved: 1, macos: 5 } as const;
/** GitHub refuses a matrix of more jobs. */
export const MAX_JOBS = 256;

/**
 * A number fixed by a target's id alone, whose bits pick its settings: the same target keeps its
 * settings whatever is added to or removed from the matrix, and the settings of different targets
 * vary independently of each other (FNV-1a, then MurmurHash3's finaliser to spread the bits).
 */
export function seed(id: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
	h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
	h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
	return (h ^ (h >>> 16)) >>> 0;
}
