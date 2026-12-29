// GitHub's hosted runners: its images and their labels, the limits of its plan, and how a job looks that never
// got a machine or lost it. Everything of the suite that holds for GitHub's machines alone is asked here.
import type { Ended, Needs, Provider, System } from './runners.ts';

/**
 * The jobs GitHub runs at once for the account: 20 in all, of which 5 on macOS, on the free plan. THE ONE VALUE to
 * change with the plan (an Enterprise's: 500 in all, 50 on macOS). Two are kept free, for the jobs around the
 * matrix (build, gate, report) and the account's other runs, which would wait for a day behind a matrix that takes
 * them all; the small groups end early and leave theirs too.
 */
const SLOTS = { total: 20, macos: 5, reserved: 2 };

/**
 * The images the matrix may use, by label, and what each brings along of what a target can need. `xcode-27` is
 * GitHub's too (runner names "GitHub Actions <n>", as the others'): macos-26 has Xcode 26 alone, and no iOS 27
 * simulator. Xcode is said only where a target asks for it, as is virtualisation.
 */
const IMAGES: Readonly<Record<string, Needs & { arch: 'x64' | 'arm64'; name: string }>> = {
	'ubuntu-22.04': { system: 'linux', version: '22.04', arch: 'x64', name: 'Ubuntu 22.04' },
	'ubuntu-24.04': { system: 'linux', version: '24.04', arch: 'x64', kvm: true, name: 'Ubuntu 24.04' },
	'ubuntu-26.04': { system: 'linux', version: '26.04', arch: 'x64', name: 'Ubuntu 26.04' },
	'windows-2022': { system: 'windows', version: '2022', arch: 'x64', name: 'Windows Server 2022' },
	'windows-2025': { system: 'windows', version: '2025', arch: 'x64', name: 'Windows Server 2025' },
	'windows-11-arm': { system: 'windows', version: '11', arch: 'arm64', name: 'Windows 11 on Arm' },
	'macos-15': { system: 'macos', version: '15', arch: 'arm64', name: 'macOS 15' },
	'macos-26': { system: 'macos', version: '26', arch: 'arm64', xcode: 26, name: 'macOS 26' },
	'xcode-27': { system: 'macos', arch: 'arm64', xcode: 27, name: 'macOS with Xcode 27' }
};

function image(label: string) {
	const found = Object.hasOwn(IMAGES, label) ? IMAGES[label] : undefined;
	if (!found) throw Error(`${label} is no image of GitHub's the matrix may use`);
	return found;
}

export const GITHUB: Provider = {
	runsOn(needs) {
		const wanted = Object.entries(needs).filter(([, value]) => value !== undefined);
		const having = Object.keys(IMAGES).filter((label) => wanted.every(([key, value]) => IMAGES[label][key as keyof Needs] === value));
		if (having.length !== 1) throw Error(`${having.length ? `${having.join(' and ')} have` : 'No image of GitHub’s has'} what a target needs: ${JSON.stringify(needs)}`);
		return having[0];
	},
	system: (label): System => image(label).system,
	systemName: (label) => image(label).name,
	labels: Object.keys(IMAGES),
	slots: SLOTS,
	/** GitHub refuses a matrix of more than 256. */
	maxJobs: 256,
	/**
	 * GitHub cancels a job that none of its machines takes ("The job was not acquired by Runner of type hosted even
	 * after multiple attempts"): macOS jobs, when it has no Mac to give, from about 15 minutes after the job entered
	 * its queue on, whether or not the plan's Macs are all in use (runs 51976516744 to 52553481303; 26 of 44 in run
	 * 51154186076). So no more jobs than the plan runs at once are put in the queue. Nothing of the target ran: it
	 * is not a result, and a later wave runs the target again.
	 */
	// It lists no runner then (null or empty); a job given without the field says nothing of it.
	neverRan: (job: Ended) => job.conclusion === 'cancelled' && job.runner_name !== undefined && !job.runner_name,
	/**
	 * GitHub's words on a job whose hosted runner it lost: the job ends as failed, its log and its results
	 * are gone (BlobNotFound), and nothing of the app was judged. 8 of the 13 jobs on the xcode-27 image in
	 * CI runs 51320866412 and 51976516744 ended so, none of the 21 on macos-26 and macos-15.
	 */
	lostMachine: (note) => /hosted runner lost communication with the server/i.test(note)
};
