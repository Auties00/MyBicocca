// GitHub's hosted runners: its images and their labels, the limits of its plan, and how a job looks that never
// got a machine or lost it. Everything of the suite that holds for GitHub's machines alone is asked here.
import type { Ended, Machines, Needs, Provider, System } from './runners.ts';

/**
 * The jobs GitHub runs at once for the account: the plan says 500, of which 50 on macOS, and a new account comes to
 * that over days (30 Dec 2026: 144). Raised here as GitHub gives more.
 */
export const GIVEN: Machines = { macos: 50, others: 95 };

/** What a run needs of it for its own jobs beside the devices, at most at once: three prototypes, the preview and the list of a next wave. */
export const ITS_OWN: Machines = { macos: 0, others: 5 };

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
	share: { macos: GIVEN.macos - ITS_OWN.macos, others: GIVEN.others - ITS_OWN.others },
	/** GitHub refuses a matrix of more than 256. */
	maxJobs: 256,
	/**
	 * GitHub cancels a job that none of its machines takes ("The job was not acquired by Runner of type hosted even
	 * after multiple attempts"): macOS jobs, when it has no Mac to give, from about 15 minutes after the job entered
	 * its queue on, whether or not the plan's Macs are all in use (runs 51976516744 to 52553481303; 26 of 44 in run
	 * 51154186076). So a run puts no more jobs in the queue than its share, and a wave after such a loss no
	 * more than GitHub had Macs for (cli/waves.ts). A job of any system ends so too after 24 hours in the queue,
	 * GitHub's limit. Nothing of the target ran: it is not a result, and a later wave runs the target again.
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
