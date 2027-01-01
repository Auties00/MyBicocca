export const NOT_A_CODE = 'A support code has ten letters and digits, like ABCDE-12345';

let asked = '';

/** Keeps a code for the Support page, as in the address it would end up in logs and the history. */
export function ask(code: string): void {
	asked = code;
}

/** The code to look up, only once. */
export function taken(): string {
	const code = asked;
	asked = '';
	return code;
}
