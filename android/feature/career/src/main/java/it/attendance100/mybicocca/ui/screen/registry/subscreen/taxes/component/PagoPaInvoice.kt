package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AccountBalance
import androidx.compose.material.icons.outlined.Print
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.component.shape.DynamicCard
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.TaxesTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.theme.PagoPaColor
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.theme.pagoPaAccentColor
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.theme.pagoPaBackgroundColor
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.theme.pagoPaContentColor
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

/**
 * Interlocking blue pagoPA half-receipt stub shown directly beneath [Invoice]: its complementary
 * serrated top edge (`border_comp_outer`) fits tooth-for-tooth against the invoice's bottom edge.
 *
 * - For paid invoices ([paid] = true): carries the pagoPA logo, transaction-success message, and
 *   the receipt/status actions inside the stub.
 * - For payable invoices: carries the pagoPA logo, payment prompt, and the pagoPA-branded Pay,
 *   Print Notice, and Check Status actions inside the stub.
 */
@Composable
fun PagoPaInvoice(
    modifier: Modifier = Modifier,
    paid: Boolean = true,
    showPay: Boolean = false,
    showPrintNotice: Boolean = false,
    showPrintReceipt: Boolean = false,
    showCheckStatus: Boolean = false,
    actionInProgress: Boolean = false,
    isOnline: Boolean = true,
    onPay: () -> Unit = {},
    onPrintNotice: () -> Unit = {},
    onPrintReceipt: () -> Unit = {},
    onCheckStatus: () -> Unit = {},
) {
    val dark = LocalDarkTheme.current
    val haptic = rememberHapticManager()
    val accent = pagoPaAccentColor()
    val content = pagoPaContentColor()
    val logoTint = if (dark) Color.White else PagoPaColor
    val hasActions = showPay || showPrintNotice || showPrintReceipt || showCheckStatus

    DynamicCard(
        topSliceRes = R.drawable.border_comp_outer,
        midSliceRes = R.drawable.body_outer,
        bottomSliceRes = R.drawable.border_outer,
        topSliceRes2 = R.drawable.border_comp_inner,
        midSliceRes2 = R.drawable.body_inner,
        bottomSliceRes2 = R.drawable.border_inner,
        sliceTopHeightDp = 10.dp,
        sliceBottomHeightDp = 10.dp,
        fill = pagoPaBackgroundColor(),
        stroke = PagoPaColor,
        modifier = modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp),
        ) {
            Spacer(Modifier.height(18.dp))
            Icon(
                painter = painterResource(id = R.drawable.pagopa_white),
                contentDescription = stringResource(R.string.taxes_pagopa),
                tint = logoTint,
                modifier = Modifier
                    .width(78.dp)
                    .height(50.dp),
            )
            Spacer(Modifier.height(8.dp))
            Text(
                text = stringResource(
                    if (paid) R.string.taxes_transaction_outcome
                    else R.string.taxes_pagopa_payment_title,
                ),
                fontWeight = FontWeight.Bold,
                fontSize = 20.sp,
                color = accent,
            )
            // The words offer both ways to pay, so they only show with both.
            if (paid || (showPay && showPrintNotice)) {
                Spacer(Modifier.height(4.dp))
                Text(
                    text = stringResource(
                        if (paid) R.string.taxes_payment_success
                        else R.string.taxes_pagopa_payment_subtitle,
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    color = content.copy(alpha = 0.88f),
                )
            }

            if (hasActions) {
                Spacer(Modifier.height(18.dp))
                PagoPaDashedDivider(color = PagoPaColor.copy(alpha = if (dark) 0.45f else 0.35f))
                Spacer(Modifier.height(18.dp))

                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (actionInProgress) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 6.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            CircularProgressIndicator(
                                color = accent,
                                modifier = Modifier.size(28.dp),
                                strokeWidth = 3.dp,
                            )
                        }
                    }

                    if (showPay) {
                        Button(
                            onClick = { haptic.tap(); onPay() },
                            enabled = !actionInProgress && isOnline,
                            shape = RoundedCornerShape(100),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = PagoPaColor,
                                contentColor = Color.White,
                            ),
                            contentPadding = PaddingValues(horizontal = 20.dp),
                            modifier = Modifier
                                .testTag(TaxesTestTags.DETAIL_PAY_BUTTON)
                                .fillMaxWidth()
                                .height(54.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.AccountBalance,
                                contentDescription = null,
                                modifier = Modifier.size(19.dp),
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = stringResource(R.string.taxes_pay_pagopa),
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    }

                    if (showPrintNotice) {
                        Button(
                            onClick = { haptic.tap(); onPrintNotice() },
                            enabled = !actionInProgress && isOnline,
                            shape = RoundedCornerShape(100),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = if (dark) Color(0xFF15293E) else Color.White,
                                contentColor = if (dark) Color.White else PagoPaColor,
                            ),
                            contentPadding = PaddingValues(horizontal = 20.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(52.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.Print,
                                contentDescription = null,
                                modifier = Modifier.size(19.dp),
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = stringResource(R.string.taxes_print_notice),
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }

                    if (showPrintReceipt) {
                        Button(
                            onClick = { haptic.tap(); onPrintReceipt() },
                            enabled = !actionInProgress && isOnline,
                            shape = RoundedCornerShape(100),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = PagoPaColor,
                                contentColor = Color.White,
                            ),
                            contentPadding = PaddingValues(horizontal = 20.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(52.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.Print,
                                contentDescription = null,
                                modifier = Modifier.size(19.dp),
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = stringResource(R.string.taxes_print_receipt),
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }

                    if (showCheckStatus) {
                        OutlinedButton(
                            onClick = { haptic.tap(); onCheckStatus() },
                            enabled = !actionInProgress,
                            shape = RoundedCornerShape(100),
                            border = BorderStroke(
                                width = 1.dp,
                                color = PagoPaColor.copy(alpha = if (dark) 0.65f else 0.45f),
                            ),
                            colors = ButtonDefaults.outlinedButtonColors(
                                contentColor = content,
                            ),
                            contentPadding = PaddingValues(horizontal = 20.dp),
                            modifier = Modifier
                                .testTag(TaxesTestTags.DETAIL_CHECK_STATUS_BUTTON)
                                .fillMaxWidth()
                                .height(48.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.Refresh,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp),
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = stringResource(R.string.taxes_check_status),
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }
                }
            }

            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun PagoPaDashedDivider(color: Color) {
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
            strokeWidth = 1.5.dp.toPx(),
        )
    }
}
