// Our PowerShell scripts (scripts/*.ps1): started one way, and what they say read as JSON.
//
// Each names the modules its commands are from (`Import-Module`). Left to look for the module of a command itself,
// PowerShell took 18 s on hosted windows-11-arm, in every script, whatever the command; told the module, it takes 0.3 s
// (GitHub run 53147821128).
import { fileURLToPath } from 'node:url';
import type { z } from 'zod';
import { run } from '../../core/process.ts';

type Script =
	| 'architecture'
	| 'askNothing'
	| 'display'
	| 'endPrograms'
	| 'minimizeWindows'
	| 'noWslWindow'
	| 'processes'
	| 'trustSigners'
	| 'unzip'
	| 'virtualDisplay'
	| 'windows';
export type Args = Readonly<Record<string, number | string>>;

/** The program and the arguments that run a script with its parameters. A machine that runs no scripts of its own (Windows 11's rule) runs this one. */
export function scriptCommand(script: Script, args: Args = {}): [string, string[]] {
	const file = fileURLToPath(new URL(`./scripts/${script}.ps1`, import.meta.url));
	const given = Object.entries(args).flatMap(([name, value]) => [`-${name}`, String(value)]);
	return ['powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, ...given]];
}

/** Runs a script whose answer is that it did not fail. */
export async function tell(script: Script, limit: number, args?: Args): Promise<void> {
	await run(...scriptCommand(script, args), { limit });
}

/** Runs a script and gives what it says, of the shape it is to have. */
export async function ask<T>(script: Script, shape: z.ZodType<T>, limit: number, args?: Args): Promise<T> {
	const { stdout } = await run(...scriptCommand(script, args), { limit });
	return shape.parse(JSON.parse(stdout));
}
