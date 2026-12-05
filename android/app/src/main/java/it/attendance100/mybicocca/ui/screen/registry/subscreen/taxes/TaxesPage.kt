package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice
import it.attendance100.mybicocca.domain.model.tax.TaxStatus
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.button.SheetFilterDropdown
import it.attendance100.mybicocca.ui.component.button.SheetHeaderActions
import it.attendance100.mybicocca.ui.component.career.CareerSwitch
import it.attendance100.mybicocca.ui.component.career.ClosedCareerMessage
import it.attendance100.mybicocca.ui.component.career.closedCareerAction
import it.attendance100.mybicocca.ui.component.career.closedCareerSubtitle
import it.attendance100.mybicocca.ui.component.career.closedCareerTitle
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component.AccountWideLabel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component.TaxInvoiceCard
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.CareerInvoices
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.TaxFilter
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.groupByFilter
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.subscreen.taxDetail.TaxDetailOverlay

/**
 * Tasse, in the same modal language as the other career-dependent sheets: the career in view's
 * invoices, then the account's, split into Da pagare / Pagate pages picked by swiping or with the
 * drop-down in the header, with the career switch at the foot. A tapped fattura row expands into
 * the full-screen hero detail ([TaxDetailOverlay]), growing from the row's on-screen bounds. A
 * closed career is read only: no pagoPA payment, and its closed state in place of an empty list.
 *
 * Reads the hoisted, shell-scoped [TaxesViewModel], so a re-open shows the cached snapshot
 * instantly while a background refresh runs.
 */
@Composable
fun TaxesPage(
    viewModel: TaxesViewModel,
) {
    val invoicesState by viewModel.careerInvoices.collectAsStateWithLifecycle()
    val syncStatus by viewModel.syncStatus.collectAsStateWithLifecycle()
    val view by viewModel.careers.collectAsStateWithLifecycle()
    val todo by viewModel.todo.collectAsStateWithLifecycle()

    LaunchedEffect(viewModel) {
        if (viewModel.invoices.value is Loadable.Loaded) viewModel.refresh()
    }

    val invoices = invoicesState.valueOrNull()
    val own = remember(invoices) { invoices?.own?.groupByFilter() }
    val accountWide = remember(invoices) { invoices?.accountWide?.groupByFilter() }
    val closed = view?.isClosed == true

    var section by remember { mutableStateOf(TaxFilter.ToPay) }
    var requestedSection by remember { mutableStateOf<TaxFilter?>(null) }
    var expanded by remember { mutableStateOf<Pair<TaxInvoice, Rect>?>(null) }

    val count = { filter: TaxFilter -> own?.get(filter).orEmpty().size + accountWide?.get(filter).orEmpty().size }
    SheetPage(
        header = SheetHeaderSpec(
            title = stringResource(R.string.registry_fees),
            subtitle = when {
                invoices == null -> null
                closed -> closedCareerSubtitle()
                else -> taxesHeaderSubtitle(invoices.all)
            },
            trailing = if (invoices != null && invoices.all.isNotEmpty()) {
                {
                    SheetHeaderActions {
                        SheetFilterDropdown(
                            options = TaxFilter.entries,
                            selected = section,
                            onSelect = { requestedSection = it },
                            label = { it.label() },
                            count = count,
                            modifier = Modifier.testTag(TaxesTestTags.FILTER),
                        )
                    }
                }
            } else {
                null
            },
        ),
    ) {
        TaxesBody(
            invoices = invoices,
            own = own,
            accountWide = accountWide,
            syncStatus = syncStatus,
            onRetry = viewModel::refresh,
            onOpenDetail = { invoice, rect -> expanded = invoice to rect },
            onSectionChange = { section = it },
            requestedSection = requestedSection,
            onSectionRequestHandled = { requestedSection = null },
            view = view,
            todo = todo,
            onShowCareer = viewModel::showCareer,
        )
    }

    expanded?.let { (invoice, rect) ->
        TaxDetailOverlay(
            invoice = invoice,
            origin = rect,
            viewModel = viewModel,
            paymentsEnabled = !closed,
            onClose = { expanded = null },
        )
    }
}

/**
 * Swaps between the error, loading (held for a beat so quick fetches don't flash it), empty
 * and pager states, with the career switch below, animating its height change as content lands
 * so the modal grows to the new size rather than snapping to it.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun TaxesBody(
    invoices: CareerInvoices?,
    own: Map<TaxFilter, List<TaxInvoice>>?,
    accountWide: Map<TaxFilter, List<TaxInvoice>>?,
    syncStatus: SyncStatus,
    onRetry: () -> Unit,
    onOpenDetail: (TaxInvoice, Rect) -> Unit,
    onSectionChange: (TaxFilter) -> Unit,
    requestedSection: TaxFilter?,
    onSectionRequestHandled: () -> Unit,
    view: CareerInView?,
    todo: Map<CareerId, Int>,
    onShowCareer: (CareerId) -> Unit,
) {
    val failure = syncStatus as? SyncStatus.Failed
    val showLoading = rememberMinDurationLoading(loading = invoices == null)
    val settled = invoices != null && !showLoading

    val motion = MaterialTheme.motionScheme
    val sizeSpec = remember(motion) { motion.defaultSpatialSpec<IntSize>() }

    Column(
        modifier = Modifier
            .testTag(TaxesTestTags.ROOT)
            .fillMaxWidth()
            .animateContentSize(animationSpec = sizeSpec),
    ) {
        when {
            failure != null && invoices == null -> Box(modifier = Modifier.testTag(TaxesTestTags.STATE_ERROR)) {
                val haptic = rememberHapticManager()
                SheetMessage(
                    icon = Icons.Outlined.CloudOff,
                    title = stringResource(R.string.common_load_failed),
                    body = stringResource(failure.cause.taxFriendlyMessage()),
                    action = { RetryButton(onClick = { haptic.tap(); onRetry() }) },
                )
            }

            invoices == null || own == null || accountWide == null || !settled ->
                Box(modifier = Modifier.testTag(TaxesTestTags.STATE_LOADING)) {
                    SheetLoadingIndicator(label = stringResource(R.string.taxes_loading))
                }

            invoices.all.isEmpty() && view?.isClosed == true -> ClosedCareerMessage(
                view = view,
                icon = Icons.AutoMirrored.Outlined.ReceiptLong,
                body = stringResource(R.string.taxes_closed),
                onSwitch = onShowCareer,
                modifier = Modifier.testTag(TaxesTestTags.STATE_EMPTY),
            )

            invoices.all.isEmpty() -> Box(
                modifier = Modifier
                    .testTag(TaxesTestTags.STATE_EMPTY)
                    .fillMaxWidth()
                    .height(400.dp)
                    .padding(bottom = 16.dp),
            ) {
                EmptyState(
                    icon = Icons.AutoMirrored.Outlined.ReceiptLong,
                    title = stringResource(R.string.taxes_empty_title),
                    body = stringResource(R.string.taxes_empty_body),
                )
            }

            else -> TaxesPager(
                own = own,
                accountWide = accountWide,
                onOpenDetail = onOpenDetail,
                onSectionChange = onSectionChange,
                requestedSection = requestedSection,
                onSectionRequestHandled = onSectionRequestHandled,
                closedView = view?.takeIf { it.isClosed },
                onShowCareer = onShowCareer,
            )
        }
        if (view != null && view.switchable) {
            CareerSwitch(
                view = view,
                todo = todo,
                onSelect = onShowCareer,
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
            )
        }
    }
}

/**
 * Swipeable Da pagare / Pagate pager, landing on the first page that has anything. Each page lists
 * the career's own invoices, then the account's under their label. The visible page is reported
 * upward for the header drop-down, and a page picked there ([requestedSection]) is scrolled to.
 * The pager is height-fixed so the modal keeps one size across pages, overscroll is off (leftover
 * fling velocity at the bound would stretch the content), and the snap is a decelerating tween:
 * the stock spring reads as a hard snap and the expressive spatial spec overshoots at the edge.
 */
@Composable
private fun TaxesPager(
    own: Map<TaxFilter, List<TaxInvoice>>,
    accountWide: Map<TaxFilter, List<TaxInvoice>>,
    onOpenDetail: (TaxInvoice, Rect) -> Unit,
    onSectionChange: (TaxFilter) -> Unit,
    requestedSection: TaxFilter?,
    onSectionRequestHandled: () -> Unit,
    closedView: CareerInView?,
    onShowCareer: (CareerId) -> Unit,
) {
    val filters = TaxFilter.entries
    val initialPage = remember(own, accountWide) {
        filters.indexOfFirst { own[it].orEmpty().isNotEmpty() || accountWide[it].orEmpty().isNotEmpty() }
            .coerceAtLeast(0)
    }
    val pagerState = rememberPagerState(initialPage = initialPage) { filters.size }

    val flingBehavior = PagerDefaults.flingBehavior(
        state = pagerState,
        snapAnimationSpec = tween(durationMillis = 350, easing = FastOutSlowInEasing),
    )

    LaunchedEffect(pagerState.targetPage) { onSectionChange(filters[pagerState.targetPage]) }
    LaunchedEffect(requestedSection) {
        val target = requestedSection ?: return@LaunchedEffect
        pagerState.animateScrollToPage(filters.indexOf(target))
        onSectionRequestHandled()
    }

    HorizontalPager(
        state = pagerState,
        flingBehavior = flingBehavior,
        overscrollEffect = null,
        modifier = Modifier
            .testTag(TaxesTestTags.STATE_CONTENT)
            .fillMaxWidth()
            .height(460.dp),
        verticalAlignment = Alignment.Top,
    ) { page ->
        val filter = filters[page]
        val mine = own[filter].orEmpty()
        val account = accountWide[filter].orEmpty()
        if (mine.isEmpty() && account.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize()) {
                if (closedView != null) {
                    EmptyState(
                        icon = filter.emptyIcon(),
                        title = closedCareerTitle(closedView),
                        body = stringResource(R.string.taxes_closed),
                        action = closedCareerAction(closedView, onShowCareer),
                    )
                } else {
                    EmptyState(
                        icon = filter.emptyIcon(),
                        title = filter.emptyTitle(),
                        body = filter.emptyBody(),
                    )
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 16.dp),
                contentPadding = PaddingValues(top = 4.dp, bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(items = mine, key = { "${page}_${it.id.value}" }) { invoice ->
                    HeroInvoiceCard(invoice = invoice, onOpenDetail = onOpenDetail)
                }
                if (account.isNotEmpty()) {
                    item(key = "${page}_account") {
                        AccountWideLabel(modifier = Modifier.testTag(TaxesTestTags.ACCOUNT_WIDE))
                    }
                    items(items = account, key = { "${page}_${it.id.value}" }) { invoice ->
                        HeroInvoiceCard(invoice = invoice, onOpenDetail = onOpenDetail)
                    }
                }
            }
        }
    }
}

/**
 * Tracks its own row bounds so a tap can hand the hero its exact starting rectangle, in
 * absolute SCREEN coordinates: the hero lives in a separate full-screen Dialog window, so
 * window-relative bounds would be off by the sheet window's own offset.
 */
@Composable
private fun HeroInvoiceCard(
    invoice: TaxInvoice,
    onOpenDetail: (TaxInvoice, Rect) -> Unit,
) {
    val view = LocalView.current
    var coords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    TaxInvoiceCard(
        invoice = invoice,
        onClick = {
            val c = coords
            if (c != null && c.isAttached) {
                val b = c.boundsInWindow()
                val loc = IntArray(2)
                view.getLocationOnScreen(loc)
                onOpenDetail(
                    invoice,
                    Rect(b.left + loc[0], b.top + loc[1], b.right + loc[0], b.bottom + loc[1]),
                )
            }
        },
        modifier = Modifier
            .testTag(TaxesTestTags.invoiceCard(invoice.id.value))
            .onGloballyPositioned { coords = it },
    )
}

/** The outstanding total while anything is due, else the invoice count ("Nessuna tassa" when none). */
@Composable
private fun taxesHeaderSubtitle(invoices: List<TaxInvoice>): String {
    if (invoices.isEmpty()) return stringResource(R.string.taxes_empty_title)
    val due = invoices
        .filter { it.status == TaxStatus.PENDING || it.status == TaxStatus.EXPIRED }
        .sumOf { it.amount }
    if (due > 0.0) return stringResource(R.string.registry_taxes_due_subtitle, formatEuro(due))
    return if (invoices.size == 1) stringResource(R.string.registry_taxes_one_invoice) else stringResource(
        R.string.registry_taxes_many_invoices,
        invoices.size
    )
}

@Composable
private fun TaxFilter.label(): String = stringResource(
    when (this) {
        TaxFilter.ToPay -> R.string.taxes_filter_to_pay
        TaxFilter.Paid -> R.string.taxes_filter_paid
    },
)

private fun TaxFilter.emptyIcon(): ImageVector = when (this) {
    TaxFilter.ToPay -> Icons.Outlined.Payments
    TaxFilter.Paid -> Icons.AutoMirrored.Outlined.ReceiptLong
}

@Composable
private fun TaxFilter.emptyTitle(): String = when (this) {
    TaxFilter.ToPay -> stringResource(R.string.taxes_empty_title_to_pay)
    TaxFilter.Paid -> stringResource(R.string.taxes_empty_title_paid)
}

@Composable
private fun TaxFilter.emptyBody(): String = when (this) {
    TaxFilter.ToPay -> stringResource(R.string.taxes_empty_body_to_pay)
    TaxFilter.Paid -> stringResource(R.string.taxes_empty_body_paid)
}
