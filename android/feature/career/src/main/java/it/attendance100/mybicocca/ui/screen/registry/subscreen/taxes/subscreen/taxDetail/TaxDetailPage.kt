package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.subscreen.taxDetail

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice
import it.attendance100.mybicocca.domain.model.tax.TaxStatus
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.TaxesTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component.InvoiceBreakdown
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component.InvoiceTicket
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component.PagoPaInvoice
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component.invoiceStubMotion
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component.invoiceTicketHero
import it.attendance100.mybicocca.ui.theme.LocalIsOnline

/**
 * The fattura opened from its row: the same ticket, unrolled with its breakdown, then the pagoPA
 * stub with the actions the invoice's status and capabilities allow. Without [paymentsEnabled]
 * (a closed career) the pay and notice actions are not offered.
 */
@Composable
fun TaxDetailPage(
    invoice: TaxInvoice,
    careerId: CareerId?,
    actionInProgress: Boolean,
    paymentsEnabled: Boolean,
    onPay: () -> Unit,
    onPrintNotice: () -> Unit,
    onPrintReceipt: () -> Unit,
    onCheckStatus: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val payable = paymentsEnabled && (invoice.status == TaxStatus.PENDING || invoice.status == TaxStatus.EXPIRED)
    val paid = invoice.status == TaxStatus.PAID
    val showPay = payable && invoice.pagoPaImmediate
    val showPrintNotice = payable && invoice.pagoPaNotice
    val showPrintReceipt = paid && invoice.pagoPaEnabled
    val showCheckStatus = invoice.pagoPaEnabled

    Column(
        modifier = modifier
            .testTag(TaxesTestTags.DETAIL_ROOT)
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 24.dp),
        // The stub's teeth bite into the ticket's.
        verticalArrangement = Arrangement.spacedBy((-6).dp),
    ) {
        InvoiceTicket(invoice, modifier = Modifier.invoiceTicketHero(careerId, invoice.id, detail = true)) {
            InvoiceBreakdown(invoice)
        }

        if (paid || showPay || showPrintNotice || showCheckStatus) {
            PagoPaInvoice(
                modifier = Modifier.invoiceStubMotion(),
                paid = paid,
                showPay = showPay,
                showPrintNotice = showPrintNotice,
                showPrintReceipt = showPrintReceipt,
                showCheckStatus = showCheckStatus,
                actionInProgress = actionInProgress,
                isOnline = LocalIsOnline.current,
                onPay = onPay,
                onPrintNotice = onPrintNotice,
                onPrintReceipt = onPrintReceipt,
                onCheckStatus = onCheckStatus,
            )
        }
    }
}
