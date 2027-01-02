/**
 * A request body with the values the API spec gives its other fields (the OAuth client, the
 * operation type…), filled in by the generated decoder: they belong to `common/api/coffeecapp`,
 * not to this code.
 */
export function withSpecDefaults<T>(decode: (json: unknown) => T | undefined, fields: object): T {
	const request = decode(fields);
	// A decoder refuses only what isn't an object.
	if (request === undefined) throw new TypeError('Request fields must be an object');
	return request;
}
