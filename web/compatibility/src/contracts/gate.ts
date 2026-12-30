// gate.json: how the gate judged a run (src/publish/gate.ts writes it), read from that run's artifact by a release that
// names the failures it accepts (src/publish/released.ts), days later perhaps: what is added here must stay optional.
import { z } from 'zod';

export const GateVerdict = z.object({
	ok: z.boolean(),
	/** The targets that failed, only when they are all that is wrong. */
	failing: z.array(z.string()),
	/** The targets with a known red (src/config/known.ts), which a pull request's run passes in spite of it. */
	known: z.array(z.string()),
	problems: z.array(z.string())
});
export type GateVerdict = z.infer<typeof GateVerdict>;
