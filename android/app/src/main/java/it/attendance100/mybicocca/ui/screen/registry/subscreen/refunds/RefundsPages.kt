package it.attendance100.mybicocca.ui.screen.registry.subscreen.refunds

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.CurrencyExchange
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.tax.Refund
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.career.CareerSwitch
import it.attendance100.mybicocca.ui.component.career.ClosedCareerMessage
import it.attendance100.mybicocca.ui.component.career.closedCareerSubtitle
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.TaxesViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component.AccountWideLabel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.formatEuro
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.formatTaxDate
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.taxFriendlyMessage

/**
 * The Rimborsi sheet's data for the career in view: [refunds] once both the refunds and the
 * invoice owners (from [TaxesViewModel]) have loaded, else null with [failure] when either fetch
 * failed first.
 */
data class RefundsState(
    val view: CareerInView?,
    val refunds: CareerRefunds?,
    val failure: Throwable?,
)

/** Joins the person's refunds with the owners of their invoices, for the career in view. */
@Composable
fun rememberRefundsState(viewModel: RefundsViewModel, taxesViewModel: TaxesViewModel): RefundsState {
    val data by viewModel.refunds.collectAsStateWithLifecycle()
    val split by taxesViewModel.invoiceSplit.collectAsStateWithLifecycle()
    val view by viewModel.careers.collectAsStateWithLifecycle()
    val refundsSync by viewModel.syncStatus.collectAsStateWithLifecycle()
    val invoicesSync by taxesViewModel.syncStatus.collectAsStateWithLifecycle()
    val list = data.valueOrNull()
    val owners = split.valueOrNull()?.owners
    val careerId = view?.id
    val refunds = remember(list, owners, careerId) {
        if (list == null || owners == null || careerId == null) null else list.forCareer(careerId, owners)
    }
    val failure = (refundsSync as? SyncStatus.Failed)?.cause?.takeIf { list == null }
        ?: (invoicesSync as? SyncStatus.Failed)?.cause?.takeIf { owners == null }
    return RefundsState(view, refunds, failure)
}

/**
 * Root page of the Rimborsi sheet (the refunds list), in the same modal language as the other
 * career-dependent sheets: the career in view's refunds, then the account's, with the career
 * switch at the foot. The sheet container, pinned morphing header ([refundsHeader]) and the list
 * -> detail page transition are owned by ModalSceneStrategy; the refund detail is a separate
 * back-stack entry (SheetRoute.RefundDetail rendering [RefundDetailPage]). A refund belongs to
 * the career owning its invoice, so the list waits for the invoices too. Refreshes in the
 * background when re-opened on an already-loaded snapshot.
 */
@Composable
fun RefundsListPage(
    viewModel: RefundsViewModel,
    taxesViewModel: TaxesViewModel,
    onOpenDetail: (refundKey: Long) -> Unit,
) {
    val state = rememberRefundsState(viewModel, taxesViewModel)

    LaunchedEffect(viewModel) {
        if (viewModel.refunds.value is Loadable.Loaded) viewModel.refresh()
    }

    RefundsListBody(
        refunds = state.refunds,
        failure = state.failure,
        onRetry = {
            viewModel.refresh()
            if (taxesViewModel.invoiceSplit.value !is Loadable.Loaded) taxesViewModel.refresh()
        },
        onOpenDetail = { onOpenDetail(it.refundKey()) },
        view = state.view,
        onShowCareer = viewModel::showCareer,
    )
}

/**
 * The Rimborsi sheet's pinned header: "3 rimborsi · 2 in lavorazione" ("Nessun rimborso" when
 * empty), or the read-only line for a [closed] career; the subtitle is null only while [refunds]
 * load.
 */
@Composable
fun refundsHeader(refunds: CareerRefunds?, closed: Boolean): SheetHeaderSpec = SheetHeaderSpec(
    title = stringResource(R.string.registry_refunds),
    subtitle = refunds?.let { if (closed) closedCareerSubtitle() else refundsHeaderSubtitle(it.all) },
)

@Composable
private fun refundsHeaderSubtitle(refunds: List<Refund>): String {
    if (refunds.isEmpty()) return stringResource(R.string.refunds_empty_title)
    val total =
        if (refunds.size == 1) stringResource(R.string.registry_refund_one) else stringResource(
            R.string.registry_refund_many,
            refunds.size
        )
    val pending = refunds.count { !it.refunded }
    return if (pending == 0) total else stringResource(
        R.string.registry_refund_pending_suffix,
        total,
        pending
    )
}

/**
 * Swaps between the error, loading (held for a beat so quick fetches don't flash it), empty
 * and list states, with the career switch below, animating its height change as content lands
 * so the modal grows to the new size rather than snapping to it.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun RefundsListBody(
    refunds: CareerRefunds?,
    failure: Throwable?,
    onRetry: () -> Unit,
    onOpenDetail: (Refund) -> Unit,
    view: CareerInView?,
    onShowCareer: (CareerId) -> Unit,
) {
    val showLoading = rememberMinDurationLoading(loading = refunds == null)
    val settled = refunds != null && !showLoading
    val hasFooter = view?.switchable == true

    val motion = MaterialTheme.motionScheme
    val sizeSpec = remember(motion) { motion.defaultSpatialSpec<IntSize>() }

    Column(
        modifier = Modifier
            .testTag(RefundsTestTags.ROOT)
            .fillMaxWidth()
            .animateContentSize(animationSpec = sizeSpec)
    ) {
        when {
            failure != null && refunds == null -> Box(modifier = Modifier.testTag(RefundsTestTags.STATE_ERROR)) {
                val haptic = rememberHapticManager()
                SheetMessage(
                    icon = Icons.Outlined.CloudOff,
                    title = stringResource(R.string.refunds_loading_failed),
                    body = stringResource(failure.taxFriendlyMessage()),
                    action = { RetryButton(onClick = { haptic.tap(); onRetry() }) },
                )
            }

            refunds == null || !settled -> Box(modifier = Modifier.testTag(RefundsTestTags.STATE_LOADING)) {
                SheetLoadingIndicator(label = stringResource(R.string.refunds_loading))
            }

            refunds.all.isEmpty() && view?.isClosed == true -> ClosedCareerMessage(
                view = view,
                icon = Icons.Outlined.CurrencyExchange,
                body = stringResource(R.string.refunds_closed),
                onSwitch = onShowCareer,
                modifier = Modifier.testTag(RefundsTestTags.STATE_EMPTY),
            )

            refunds.all.isEmpty() -> Box(
                modifier = Modifier
                    .testTag(RefundsTestTags.STATE_EMPTY)
                    .fillMaxWidth()
                    .height(400.dp)
                    .padding(bottom = 16.dp),
            ) {
                EmptyState(
                    icon = Icons.Outlined.CurrencyExchange,
                    title = stringResource(R.string.refunds_empty_title),
                    body = stringResource(R.string.refunds_empty_body),
                )
            }

            else -> LazyColumn(
                modifier = Modifier
                    .testTag(RefundsTestTags.STATE_CONTENT)
                    .fillMaxWidth()
                    .heightIn(max = 560.dp)
                    .padding(horizontal = 16.dp),
                contentPadding = PaddingValues(bottom = if (hasFooter) 8.dp else 24.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                val refundedTotal = refunds.all.filter { it.refunded }.sumOf { it.amount ?: 0.0 }
                if (refundedTotal > 0.0) {
                    item(key = "summary") {
                        RefundsSummaryCard(
                            refundedTotal = refundedTotal,
                            modifier = Modifier.padding(bottom = 10.dp),
                        )
                    }
                }
                refundRows(refunds.own, onOpenDetail)
                if (refunds.accountWide.isNotEmpty()) {
                    item(key = "account") {
                        AccountWideLabel(modifier = Modifier.testTag(RefundsTestTags.ACCOUNT_WIDE))
                    }
                    refundRows(refunds.accountWide, onOpenDetail)
                }
            }
        }
        if (hasFooter && view != null) {
            CareerSwitch(
                view = view,
                onSelect = onShowCareer,
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 24.dp),
            )
        }
    }
}

/** One connected group of refund rows. */
private fun LazyListScope.refundRows(refunds: List<Refund>, onOpenDetail: (Refund) -> Unit) {
    itemsIndexed(
        items = refunds,
        key = { _, refund -> refund.refundKey() },
    ) { index, refund ->
        val haptic = rememberHapticManager()
        RefundRow(
            refund = refund,
            isFirst = index == 0,
            isLast = index == refunds.lastIndex,
            onClick = { haptic.tap(); onOpenDetail(refund) },
        )
    }
}

/** Hero strip atop the list: the total already credited back, in the brand-tinted container. */
@Composable
private fun RefundsSummaryCard(
    refundedTotal: Double,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(24.dp))
            .background(scheme.primaryContainer)
            .padding(horizontal = 20.dp, vertical = 18.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(
            text = stringResource(R.string.refunds_total_label),
            fontSize = 11.sp,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = 0.8.sp,
            color = scheme.onPrimaryContainer,
        )
        Text(
            text = formatEuro(refundedTotal),
            style = MaterialTheme.typography.headlineMedium,
            fontWeight = FontWeight.Bold,
            color = scheme.onPrimaryContainer,
        )
    }
}

/**
 * Segmented group row like the buildings / ISEE lists: 28dp corners cap the group's ends, 6dp
 * where rows touch. A status-tinted icon tile leads, the amount + a.a. follow, a status pill
 * trails.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun RefundRow(
    refund: Refund,
    isFirst: Boolean,
    isLast: Boolean,
    onClick: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val tileColor = if (refund.refunded) scheme.primaryContainer else scheme.surfaceContainerHighest
    val tileTint = if (refund.refunded) scheme.onPrimaryContainer else scheme.onSurfaceVariant
    Surface(
        modifier = Modifier
            .testTag(RefundsTestTags.row(refund.refundKey()))
            .fillMaxWidth(),
        shape = RoundedCornerShape(
            topStart = if (isFirst) 28.dp else 6.dp,
            topEnd = if (isFirst) 28.dp else 6.dp,
            bottomStart = if (isLast) 28.dp else 6.dp,
            bottomEnd = if (isLast) 28.dp else 6.dp,
        ),
        color = scheme.surfaceContainer,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = onClick)
                .padding(16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Surface(shape = RoundedCornerShape(14.dp), color = tileColor) {
                Box(modifier = Modifier.size(44.dp), contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.Outlined.CurrencyExchange,
                        contentDescription = null,
                        tint = tileTint,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = refund.amount?.let { formatEuro(it) } ?: "—",
                    style = MaterialTheme.typography.titleMediumEmphasized,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                refund.academicYearLabel()?.let { year ->
                    Text(
                        text = stringResource(R.string.refunds_academic_year, year),
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                    )
                }
            }
            RefundStatusPill(refunded = refund.refunded)
            Icon(
                imageVector = Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                contentDescription = null,
                tint = scheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun RefundStatusPill(refunded: Boolean) {
    val scheme = MaterialTheme.colorScheme
    val container = if (refunded) scheme.tertiaryContainer else scheme.surfaceContainerHighest
    val content = if (refunded) scheme.onTertiaryContainer else scheme.onSurfaceVariant
    Box(
        modifier = Modifier
            .background(container, CircleShape)
            .padding(horizontal = 12.dp, vertical = 6.dp),
    ) {
        Text(
            text = if (refunded) stringResource(R.string.refunds_status_refunded) else stringResource(
                R.string.refunds_status_processing
            ),
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.SemiBold,
            color = content,
        )
    }
}

/**
 * One refund as a headerless page inside the sheet pager: the morphing header carries the
 * amount + a.a., the hero card restates the amount with its status pill, and the sections
 * below list every field Esse3 returns for the refund.
 */
@Composable
fun RefundDetailPage(
    refund: Refund,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    LazyColumn(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(max = 560.dp)
            .padding(horizontal = 20.dp),
        contentPadding = PaddingValues(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(20.dp))
                    .background(scheme.surfaceContainerHigh)
                    .padding(vertical = 22.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    text = stringResource(R.string.refunds_amount_label),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = 0.8.sp,
                    color = scheme.primary,
                )
                Text(
                    text = refund.amount?.let { formatEuro(it) } ?: "—",
                    style = MaterialTheme.typography.displaySmall,
                    fontWeight = FontWeight.Bold,
                    color = scheme.onSurface,
                    textAlign = TextAlign.Center,
                )
                RefundStatusPill(refunded = refund.refunded)
            }
        }

        item {
            DetailSection(
                title = stringResource(R.string.refunds_section_status),
                rows = buildList {
                    refund.creditDate?.let { add(stringResource(R.string.refunds_credit_date) to it.formatTaxDate()) }
                    refund.mandateNumber?.let { add(stringResource(R.string.refunds_mandate_number) to it) }
                    refund.collectedBy?.let { add(stringResource(R.string.refunds_collected_by) to it) }
                },
            )
        }

        item {
            DetailSection(
                title = stringResource(R.string.refunds_section_details),
                rows = buildList {
                    refund.reasonCode?.let { add(stringResource(R.string.refunds_reason_code) to it) }
                    refund.description?.let { add(stringResource(R.string.refunds_description) to it) }
                    refund.issueDate?.let { add(stringResource(R.string.refunds_issue_date) to it.formatTaxDate()) }
                    refund.processingDate?.let { add(stringResource(R.string.refunds_processing_date) to it.formatTaxDate()) }
                    refund.paymentDate?.let { add(stringResource(R.string.refunds_payment_date) to it.formatTaxDate()) }
                    refund.note?.let { add(stringResource(R.string.refunds_note) to it) }
                },
            )
        }
    }
}

@Composable
private fun DetailSection(
    title: String,
    rows: List<Pair<String, String>>,
) {
    if (rows.isEmpty()) return
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(scheme.surfaceContainerHigh)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(
            text = title.uppercase(),
            fontSize = 11.sp,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = 0.8.sp,
            color = scheme.primary,
        )
        rows.forEach { (label, value) ->
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                Text(
                    text = label,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Medium,
                    color = scheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    text = value,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.onSurface,
                    textAlign = TextAlign.End,
                    modifier = Modifier.weight(1.3f),
                )
            }
        }
    }
}

/**
 * Refunds with a null invoiceId are rare but possible; identity is the fallback so each row
 * still gets a stable selection/list key.
 */
fun Refund.refundKey(): Long = invoiceId ?: hashCode().toLong()

/** academicYear 2024 -> "2024/25". */
private fun Refund.academicYearLabel(): String? =
    academicYear?.let { "$it/${"%02d".format((it + 1) % 100)}" }

/**
 * A refund's detail page header: its amount over its academic year; [refund] is null only while it
 * loads (or as it is evicted).
 */
@Composable
fun refundDetailHeader(refund: Refund?): SheetHeaderSpec =
    if (refund == null) {
        SheetHeaderSpec(title = stringResource(R.string.registry_refunds), subtitle = null)
    } else {
        SheetHeaderSpec(
            title = refund.amount?.let { formatEuro(it) }
                ?: stringResource(R.string.registry_refund_fallback_title),
            subtitle = refund.academicYearLabel()
                ?.let { stringResource(R.string.registry_refund_academic_year_subtitle, it) }
                ?: stringResource(R.string.registry_refund_details_subtitle),
        )
    }
