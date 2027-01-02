package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state

import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.tax.InvoiceId
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice

/**
 * The person's invoices by owner. Esse3 lists every invoice under each career but joins only that
 * career's charges (addebiti) to it, so an invoice belongs to the career whose charges carry it
 * ([owned], with those charges). One that no career charges, such as a competition fee or a
 * certificate, is the account's ([accountWide]): it is listed under every career, never guessed
 * into one.
 */
data class InvoiceSplit(
    val owned: Map<CareerId, List<TaxInvoice>>,
    val accountWide: List<TaxInvoice>,
) {
    /** Every invoice once, the careers' own before the account's. */
    val all: List<TaxInvoice> = (owned.values.flatten() + accountWide).distinctBy { it.id }

    /** The career each owned invoice belongs to. */
    val owners: Map<InvoiceId, CareerId> = buildMap {
        owned.forEach { (careerId, invoices) -> invoices.forEach { putIfAbsent(it.id, careerId) } }
    }

    fun of(careerId: CareerId): CareerInvoices = CareerInvoices(owned[careerId].orEmpty(), accountWide)
}

/** What the Tasse sheet lists for one career: its own invoices, then the account's. */
data class CareerInvoices(
    val own: List<TaxInvoice>,
    val accountWide: List<TaxInvoice>,
) {
    val all: List<TaxInvoice> get() = own + accountWide
}

/** Splits the invoices as read through each career (in display order) by owner. */
fun splitInvoices(read: List<Pair<CareerId, List<TaxInvoice>>>): InvoiceSplit {
    val owned = read.associate { (careerId, invoices) -> careerId to invoices.filter { it.items.isNotEmpty() } }
    val ownedIds = owned.values.flatten().mapTo(HashSet()) { it.id }
    val accountWide = read.flatMap { it.second }.filter { it.id !in ownedIds }.distinctBy { it.id }
    return InvoiceSplit(owned, accountWide)
}
