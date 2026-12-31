// The machines the matrix runs on: what a target needs of one, and who gives it (`provider`). The targets name
// needs, never a provider's own labels; what the provider knows (its labels, how many jobs it takes at once, how
// a job looks that never got a machine) is in its file, today githubRunners.ts alone. Also the seed that picks
// each target's settings from its id.
import { GITHUB } from './githubRunners.ts';

export type System = 'linux' | 'windows' | 'macos';

/** What a target needs of its machine; what it leaves out it does not mind. */
export interface Needs {
	system: System;
	/** Ubuntu's (`24.04`), Windows' (`2025`, `11`) or macOS's (`26`). */
	version?: string;
	arch?: 'x64' | 'arm64';
	/** The major version of Xcode, for its iOS simulators. */
	xcode?: number;
	/** Hardware virtualisation, for the Android emulator. */
	kvm?: true;
}

/** What tells how a job ended: of GitHub's list of a run's jobs. */
export interface Ended {
	conclusion?: string | null;
	/** Empty for a job no machine ever took. */
	runner_name?: string | null;
}

/** Numbers of machines: Macs, of which there are far fewer, and all others. */
export interface Machines {
	readonly macos: number;
	readonly others: number;
}

export interface Provider {
	/** The label of the one kind of machine that has what is needed (the job's `runs-on`); throws where none or several do. */
	runsOn(needs: Needs): string;
	/** The system of a label, and its name for people. */
	system(label: string): System;
	systemName(label: string): string;
	readonly labels: readonly string[];
	/** The jobs one run may have at once, whatever their groups and however they are called. */
	readonly share: Machines;
	/** A matrix must have fewer jobs. */
	readonly maxJobs: number;
	/** Whether a job ended before any machine took it. */
	neverRan(job: Ended): boolean;
	/** Whether a note on a failed job says that its machine was lost under it. */
	lostMachine(note: string): boolean;
}

export const provider: Provider = GITHUB;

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
