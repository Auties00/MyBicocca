package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.tax.InvoiceId
import it.attendance100.mybicocca.domain.model.tax.TaxChargeItem
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice
import it.attendance100.mybicocca.domain.model.tax.TaxStatus
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.splitInvoices
import org.junit.Test

/**
 * Esse3 lists every invoice of the person under each career, with only that career's charges: an
 * invoice belongs to the career whose charges carry it, and one no career charges is the account's.
 */
class SplitInvoicesTest {

    private val newest = CareerId(2L)
    private val older = CareerId(1L)

    private val split = splitInvoices(
        listOf(
            newest to listOf(
                invoice(10L, listOf(line("Contributo LM"))),
                invoice(11L, emptyList()),
                invoice(12L, emptyList()),
            ),
            older to listOf(
                invoice(10L, emptyList()),
                invoice(11L, listOf(line("Contributo L"))),
                invoice(12L, emptyList()),
            ),
        ),
    )

    @Test
    fun `an invoice belongs to the career whose charges carry it`() {
        assertThat(split.owned[newest]!!.map { it.id.value }).containsExactly(10L)
        assertThat(split.owned[older]!!.map { it.id.value }).containsExactly(11L)
        assertThat(split.owned[older]!!.single().items.map { it.description }).containsExactly("Contributo L")
        assertThat(split.owners).containsExactly(InvoiceId(10L), newest, InvoiceId(11L), older)
    }

    @Test
    fun `an invoice no career charges is the account's, once`() {
        assertThat(split.accountWide.map { it.id.value }).containsExactly(12L)
        assertThat(split.of(older).all.map { it.id.value }).containsExactly(11L, 12L).inOrder()
        assertThat(split.of(newest).all.map { it.id.value }).containsExactly(10L, 12L).inOrder()
    }

    @Test
    fun `every invoice shows once overall`() {
        assertThat(split.all.map { it.id.value }).containsExactly(10L, 11L, 12L).inOrder()
    }

    private fun line(description: String) = TaxChargeItem(description, 100.0, null, null)

    private fun invoice(id: Long, items: List<TaxChargeItem>) = TaxInvoice(
        id = InvoiceId(id),
        academicYear = 2025,
        title = "Rata $id",
        amount = 100.0,
        paidAmount = null,
        status = TaxStatus.PENDING,
        issueDate = null,
        expiration = null,
        paymentDate = null,
        pagoPaEnabled = true,
        pagoPaImmediate = false,
        pagoPaNotice = true,
        iuv = null,
        noticeCode = null,
        items = items,
    )
}
