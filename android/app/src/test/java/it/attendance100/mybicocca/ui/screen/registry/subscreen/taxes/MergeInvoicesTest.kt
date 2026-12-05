package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.tax.InvoiceId
import it.attendance100.mybicocca.domain.model.tax.TaxChargeItem
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice
import it.attendance100.mybicocca.domain.model.tax.TaxStatus
import org.junit.Test

/**
 * Invoices belong to the person: read through two careers they show once, with the charge lines of
 * both, and the actions on each go through the career that listed it first.
 */
class MergeInvoicesTest {

    private val newest = CareerId(2L)
    private val older = CareerId(1L)

    @Test
    fun `an invoice listed by two careers shows once with every charge line`() {
        val shared = invoice(10L, listOf(line("Contributo LM")))
        val (merged, careers) = mergeInvoices(
            listOf(
                newest to listOf(shared, invoice(11L, emptyList())),
                older to listOf(invoice(10L, listOf(line("Contributo L"), line("Contributo LM"))), invoice(12L, emptyList())),
            ),
        )

        assertThat(merged.map { it.id.value }).containsExactly(10L, 11L, 12L).inOrder()
        assertThat(merged.first().items.map { it.description }).containsExactly("Contributo LM", "Contributo L").inOrder()
        assertThat(careers[InvoiceId(10L)]).isEqualTo(newest)
        assertThat(careers[InvoiceId(12L)]).isEqualTo(older)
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
