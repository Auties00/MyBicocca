package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component

import android.content.res.Configuration
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.tax.InvoiceId
import it.attendance100.mybicocca.domain.model.tax.TaxChargeItem
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice
import it.attendance100.mybicocca.domain.model.tax.TaxStatus
import it.attendance100.mybicocca.ui.component.shape.DynamicCard
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.formatEuro
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.formatTaxDate
import it.attendance100.mybicocca.ui.screen.registry.theme.RegistryAccent
import it.attendance100.mybicocca.ui.screen.registry.theme.registryAccent
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.accentText
import java.time.LocalDate

/**
 * One fattura as a paper ticket. The list shows it as is; the detail passes [details], which grow
 * below the same header. Both sides therefore lay the header out identically, so a single shared
 * element carries the whole ticket from one to the other.
 */
@Composable
fun InvoiceTicket(
    invoice: TaxInvoice,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    details: (@Composable ColumnScope.() -> Unit)? = null,
) {
    val scheme = MaterialTheme.colorScheme
    DynamicCard(
        topSliceRes = R.drawable.border_outer,
        midSliceRes = R.drawable.body_outer,
        bottomSliceRes = R.drawable.border_outer,
        sliceTopHeightDp = 10.dp,
        sliceBottomHeightDp = 10.dp,
        fill = scheme.surfaceContainerLowest,
        stroke = scheme.primary,
        onClick = onClick,
        modifier = modifier.fillMaxWidth(),
    ) {
        // Laid out at full height even while the ticket is shorter, so it unrolls instead of squashing.
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .wrapContentHeight(align = Alignment.Top, unbounded = true)
                .padding(horizontal = 24.dp),
        ) {
            TicketHeader(invoice)
            details?.invoke(this)
        }
    }
}

@Composable
private fun TicketHeader(invoice: TaxInvoice) {
    val scheme = MaterialTheme.colorScheme
    val statusColor = invoice.statusColor()
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 18.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Surface(color = statusColor.copy(alpha = 0.12f), shape = RoundedCornerShape(100)) {
                Text(
                    text = invoice.statusLabel(),
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.Bold,
                    color = statusColor,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                )
            }
            Text(
                text = stringResource(R.string.taxes_invoice_number, invoice.id.value),
                style = MaterialTheme.typography.labelMedium,
                color = scheme.onSurfaceVariant,
            )
        }

        Spacer(Modifier.height(12.dp))
        Text(
            text = formatEuro(invoice.amount),
            style = MaterialTheme.typography.headlineLarge,
            fontWeight = FontWeight.Bold,
            color = scheme.onSurface,
        )
        Text(
            text = invoice.title,
            style = MaterialTheme.typography.bodyLarge,
            color = scheme.onSurface,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )

        Spacer(Modifier.height(8.dp))
        val paidOn = invoice.paymentDate?.takeIf { invoice.status == TaxStatus.PAID }
        Text(
            text = if (paidOn != null) {
                stringResource(R.string.taxes_status_paid_on, paidOn.formatTaxDate())
            } else {
                "${stringResource(R.string.taxes_deadline)} ${invoice.expiration?.formatTaxDate() ?: "-"}"
            },
            style = MaterialTheme.typography.bodySmall,
            color = scheme.onSurfaceVariant,
        )
    }
}

/** What the ticket grows below the tear line: notice data, then one row per charge. */
@Composable
fun ColumnScope.InvoiceBreakdown(invoice: TaxInvoice) {
    TearLine()
    Spacer(Modifier.height(12.dp))

    invoice.noticeCode?.let { InfoRow(stringResource(R.string.taxes_bulletin_code), it) }
    if (invoice.pagoPaEnabled) {
        InfoRow(stringResource(R.string.taxes_modality), stringResource(R.string.taxes_pagopa))
    }

    if (invoice.items.isNotEmpty()) {
        Spacer(Modifier.height(12.dp))
        TearLine()
        Spacer(Modifier.height(8.dp))
        val year = invoice.academicYear?.let { "$it/${(it + 1) % 100}" }
        invoice.items.forEach { item -> ChargeRow(item, year) }
    }

    Spacer(Modifier.height(12.dp))
}

@Composable
private fun InfoRow(label: String, value: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Bold,
        )
        Spacer(Modifier.width(16.dp))
        Text(
            text = value,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.End,
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun ChargeRow(item: TaxChargeItem, year: String?) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 8.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Column(Modifier.weight(1f)) {
            Text(text = item.description, style = MaterialTheme.typography.bodyMedium)
            val caption = listOfNotNull(item.installmentDescription, year).joinToString(" · ")
            if (caption.isNotEmpty()) {
                Text(
                    text = caption,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Spacer(Modifier.width(16.dp))
        Text(
            text = formatEuro(item.amount),
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Bold,
        )
    }
}

@Composable
private fun TearLine() {
    val color = MaterialTheme.colorScheme.outlineVariant
    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .height(1.dp),
    ) {
        drawLine(
            color = color,
            start = Offset(0f, 0f),
            end = Offset(size.width, 0f),
            pathEffect = PathEffect.dashPathEffect(floatArrayOf(10f, 10f), 0f),
            strokeWidth = 2.dp.toPx(),
        )
    }
}

@Composable
private fun TaxInvoice.statusLabel(): String = stringResource(
    when (status) {
        TaxStatus.PAID -> R.string.taxes_status_paid
        TaxStatus.PENDING -> R.string.taxes_status_pending
        TaxStatus.EXPIRED -> R.string.taxes_status_expired
        TaxStatus.CANCELED -> R.string.taxes_status_canceled
    },
)

@Composable
private fun TaxInvoice.statusColor(): Color = when (status) {
    TaxStatus.PAID -> MaterialTheme.colorScheme.accentText(registryAccent(RegistryAccent.Success), tint = 0.12f)
    TaxStatus.PENDING, TaxStatus.EXPIRED -> MaterialTheme.colorScheme.error
    TaxStatus.CANCELED -> MaterialTheme.colorScheme.onSurfaceVariant
}

private fun previewInvoice(status: TaxStatus) = TaxInvoice(
    id = InvoiceId(6003),
    academicYear = 2025,
    title = "Terza rata 2025/26",
    amount = 612.0,
    paidAmount = null,
    status = status,
    issueDate = null,
    expiration = LocalDate.of(2026, 7, 15),
    paymentDate = if (status == TaxStatus.PAID) LocalDate.of(2026, 7, 2) else null,
    pagoPaEnabled = true,
    pagoPaImmediate = true,
    pagoPaNotice = true,
    iuv = null,
    noticeCode = "3010 0000 0000 6003",
    items = listOf(TaxChargeItem("Contributo onnicomprensivo", 612.0, "Terza rata", null)),
)

@Preview(name = "In the list, to pay")
@Preview(name = "In the list, to pay, dark", uiMode = Configuration.UI_MODE_NIGHT_YES)
@Composable
private fun InvoiceTicketPreview() {
    BicoccaTheme(dark = isSystemInDarkTheme()) {
        InvoiceTicket(previewInvoice(TaxStatus.PENDING), Modifier.padding(16.dp), onClick = {})
    }
}

@Preview(name = "Detail, paid")
@Preview(name = "Detail, paid, dark", uiMode = Configuration.UI_MODE_NIGHT_YES)
@Composable
private fun InvoiceTicketDetailPreview() {
    BicoccaTheme(dark = isSystemInDarkTheme()) {
        val invoice = previewInvoice(TaxStatus.PAID)
        InvoiceTicket(invoice, Modifier.padding(16.dp)) { InvoiceBreakdown(invoice) }
    }
}
