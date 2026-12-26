import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import type { Invoice, InvoiceStatus } from '../invoices.ts';
import Receipt from './Receipt.svelte';

vi.mock('../context.ts', () => ({ usePaymentsView: () => ({ level: 'h3' }) }));

describe('the name an invoice is read out by', () => {
	const id = 6003;
	const name = (status: InvoiceStatus) => {
		const invoice = {
			id,
			academicYear: 2026,
			amount: 612,
			status,
			issued: null,
			expires: new Date(2027, 6, 15),
			paidOn: status === 'paid' ? new Date(2027, 6, 2) : null,
			items: [],
			title: 'Terza rata'
		} as unknown as Invoice;
		const { body } = render(Receipt, { props: { invoice, today: new Date(2027, 6, 1) } });
		return body.match(/<article[^>]*aria-label="([^"]*)"/)?.[1];
	};

	it('a receipt once it is paid', () => {
		expect(name('paid')).toBe(m.payments_receipt_label({ id }));
	});

	it.each(['pending', 'expired', 'canceled'] as const)('%s: an invoice', (status) => {
		expect(name(status)).toBe(m.payments_invoice_number({ id }));
	});
});
