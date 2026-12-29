import { Esse3Error } from '@mybicocca/data-api/esse3';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { describe, expect, it } from 'vitest';
import { LoginError, NetworkError, RelayError, ServiceDownError } from '#lib/api/errors.ts';
import { CredentialsRefusedError } from '#lib/api/auth/esse3Token.ts';
import { classifySignInFailure } from './signIn.ts';

describe('classifySignInFailure', () => {
	it('blames the credentials when either service refused them', () => {
		expect(classifySignInFailure([new CredentialsRefusedError(401)])).toBe('bad_credentials');
		expect(classifySignInFailure([new CredentialsRefusedError(403), new NetworkError('x')])).toBe(
			'bad_credentials'
		);
		expect(
			classifySignInFailure([new NetworkError('x'), new LoginError('moodle', 'x', true)])
		).toBe('bad_credentials');
	});

	it('blames the connection for network failures alone', () => {
		expect(classifySignInFailure([new NetworkError('x')])).toBe('no_connection');
	});

	it('says a service that is down is unavailable, whatever a server failure says of the credentials', () => {
		expect(classifySignInFailure([new Esse3Error(new ApiFailure(503, undefined, 'x'))])).toBe(
			'unavailable'
		);
		expect(
			classifySignInFailure([
				new Esse3Error(new ApiFailure(500, '-1', 'Credenziali errate', 'Credenziali errate'))
			])
		).toBe('unavailable');
		expect(classifySignInFailure([new ServiceDownError('esse3', 'x')])).toBe('unavailable');
	});

	it('tells servers that took too long apart, unless the device is offline', () => {
		expect(classifySignInFailure([new RelayError('upstream_timeout', 504, 'x')])).toBe('timeout');
		expect(classifySignInFailure([new DOMException('Sign-in took too long', 'TimeoutError')])).toBe(
			'timeout'
		);
		expect(
			classifySignInFailure([
				new DOMException('x', 'TimeoutError'),
				new NetworkError('x', { offline: true })
			])
		).toBe('no_connection');
	});

	it('reports anything else as unknown', () => {
		expect(classifySignInFailure([new LoginError('moodle', 'Missing login button')])).toBe(
			'unknown'
		);
	});
});
