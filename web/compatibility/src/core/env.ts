// The environment, read once where a command starts (cli/) and handed on as values.
import { z } from 'zod';
import { BadInput } from './errors.ts';

/** What the schema makes of the environment. An empty variable is an unset one: a workflow sets what it has no value for to ''. */
export function readEnv<S extends z.ZodType>(schema: S, env: NodeJS.ProcessEnv = process.env): z.output<S> {
	const given = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined && value !== ''));
	const read = schema.safeParse(given);
	if (!read.success) throw new BadInput(`The environment is not as it should be:\n${z.prettifyError(read.error)}`);
	return read.data;
}

/** JSON of a file, a variable or another process, checked; `what` names it in the error. */
export function parseJson<S extends z.ZodType>(text: string, schema: S, what: string): z.output<S> {
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch (cause) {
		throw new BadInput(`${what} is no JSON`, { cause });
	}
	const read = schema.safeParse(json);
	if (!read.success) throw new BadInput(`${what} is not as it should be:\n${z.prettifyError(read.error)}`);
	return read.data;
}
