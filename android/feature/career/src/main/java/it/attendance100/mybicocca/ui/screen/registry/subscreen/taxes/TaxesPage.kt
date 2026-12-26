package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes

import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.tax.InvoiceId
import it.attendance100.mybicocca.domain.model.tax.TaxInvoice
import it.attendance100.mybicocca.domain.model.tax.TaxStatus
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.button.SheetFilterDropdown
import it.attendance100.mybicocca.ui.component.button.SheetHeaderActions
import it.attendance100.mybicocca.ui.component.career.CareerPager
import it.attendance100.mybicocca.ui.component.career.CareerSwitch
import it.attendance100.mybicocca.ui.component.career.rememberCareerPagerState
import it.attendance100.mybicocca.ui.component.career.ClosedCareerMessage
import it.attendance100.mybicocca.ui.component.career.closedCareerSubtitle
import it.attendance100.mybicocca.ui.component.career.closedCareerTitle
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.input.SegmentedSwitch
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.screen.LoadAfterSignIn
import it.attendance100.mybicocca.ui.navigation.DisposableEffectOnPop
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component.AccountWideLabel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.CareerInvoices
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.InvoiceSplit
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.TaxFilter
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.groupByFilter
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.taxFilter
import kotlinx.coroutines.launch
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.platform.LocalContext
import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.ui.component.feedback.SavedDataNotice
import it.attendance100.mybicocca.ui.component.modal.SheetOutcome
import it.attendance100.mybicocca.ui.component.modal.SheetPageSlide
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.component.modal.SheetResultPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component.InvoiceTicket
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component.invoiceTicketHero
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.state.TaxEvent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.subscreen.taxDetail.TaxDetailPage

private data class OpenedInvoice(val careerId: CareerId?, val invoice: TaxInvoice)

private sealed interface TaxesSheetPage {
    data object Overview : TaxesSheetPage
    data class Detail(val opened: OpenedInvoice) : TaxesSheetPage
    data class Result(val opened: OpenedInvoice, val outcome: SheetOutcome) : TaxesSheetPage
}

/** The career whose list a ticket sits in, part of its shared-element identity. */
private val LocalTaxesCareer = compositionLocalOf<CareerId?> { null }

/**
 * Tasse, in the same modal language as the other career-dependent sheets: the career in view's
 * invoices, then the account's, split into Da pagare / Pagate pages picked by swiping or with the
 * drop-down in the header, with the career switch at the foot. A tapped fattura's ticket unrolls
 * into its detail ([TaxDetailPage]) as a page of this sheet, so the move follows the back gesture;
 * pagoPA action outcomes are a result page on top of it. A closed career is read only: no pagoPA
 * payment, and its closed state in place of an empty list.
 *
 * Reads the hoisted, shell-scoped [TaxesViewModel], so a re-open shows the cached snapshot
 * instantly while a background refresh runs.
 */
@Composable
fun TaxesPage(
    viewModel: TaxesViewModel,
) {
    val invoicesState by viewModel.careerInvoices.collectAsStateWithLifecycle()
    val split by viewModel.invoiceSplit.collectAsStateWithLifecycle()
    val syncStatus by viewModel.syncStatus.collectAsStateWithLifecycle()
    val view by viewModel.careers.collectAsStateWithLifecycle()
    val todo by viewModel.todo.collectAsStateWithLifecycle()
    val pendingInvoice by viewModel.pendingInvoice.collectAsStateWithLifecycle()

    LaunchedEffect(viewModel) {
        if (viewModel.invoices.value is Loadable.Loaded) viewModel.refresh()
    }
    LoadAfterSignIn(AccountService.ESSE3) { viewModel.refresh() }
    DisposableEffectOnPop { viewModel.clearPendingInvoice() }

    val invoices = invoicesState.valueOrNull()
    val own = remember(invoices) { invoices?.own?.groupByFilter() }
    val accountWide = remember(invoices) { invoices?.accountWide?.groupByFilter() }
    val closed = view?.isClosed == true
    val allInvoices by viewModel.invoices.collectAsStateWithLifecycle()
    val actionInProgress by viewModel.actionInProgress.collectAsStateWithLifecycle()

    var section by remember { mutableStateOf(TaxFilter.ToPay) }
    var requestedSection by remember { mutableStateOf<TaxFilter?>(null) }
    var opened by remember { mutableStateOf<OpenedInvoice?>(null) }
    var outcome by remember { mutableStateOf<SheetOutcome?>(null) }
    // A reply that lands after its invoice was left must not open over another one.
    var askedFor by remember { mutableStateOf<InvoiceId?>(null) }
    fun report(result: SheetOutcome) {
        if (opened?.invoice?.id == askedFor) outcome = result
    }
    // The list leaves composition under the detail; its scroll and tab must survive for the way back.
    val listState = rememberSaveableStateHolder()

    val context = LocalContext.current
    LaunchedEffect(viewModel) {
        viewModel.events.collect { event ->
            when (event) {
                is TaxEvent.OpenUrl -> openExternalUrl(context, event.url)
                is TaxEvent.OpenPdf -> runCatching { openPdfDocument(context, event.bytes, event.fileName) }
                    .onFailure { report(SheetOutcome.Error("Impossibile aprire il documento")) }
                is TaxEvent.ShowMessage -> report(SheetOutcome.Info(event.message.asString(context)))
            }
        }
    }

    LaunchedEffect(pendingInvoice, split, view) {
        val pending = pendingInvoice ?: return@LaunchedEffect
        val loadedSplit = (split as? Loadable.Loaded)?.value ?: return@LaunchedEffect
        val target = loadedSplit.all.firstOrNull { it.id.value == pending.invoiceId }
        if (target != null) {
            val ownerCareerId = loadedSplit.owners[target.id]
            if (ownerCareerId != null && view?.id != ownerCareerId) {
                viewModel.showCareer(ownerCareerId)
                return@LaunchedEffect
            }
            requestedSection = target.taxFilter()
            opened = OpenedInvoice(view?.id, target)
        } else {
            requestedSection = if (pending.isPaid) TaxFilter.Paid else TaxFilter.ToPay
        }
        viewModel.clearPendingInvoice()
    }

    val count = { filter: TaxFilter -> own?.get(filter).orEmpty().size + accountWide?.get(filter).orEmpty().size }
    val page = opened?.let { current ->
        outcome?.let { TaxesSheetPage.Result(current, it) } ?: TaxesSheetPage.Detail(current)
    } ?: TaxesSheetPage.Overview
    val listHeader = SheetHeaderSpec(
            title = stringResource(R.string.registry_fees),
            subtitle = when {
                invoices == null -> null
                closed -> closedCareerSubtitle()
                else -> taxesHeaderSubtitle(invoices.all)
            },
            trailing = if (invoices != null && view?.several == true && invoices.all.isNotEmpty()) {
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
        )

    SheetPager(
        page = page,
        depth = {
            when (it) {
                TaxesSheetPage.Overview -> 0
                is TaxesSheetPage.Detail -> 1
                is TaxesSheetPage.Result -> 2
            }
        },
        backTo = when (page) {
            TaxesSheetPage.Overview -> null
            is TaxesSheetPage.Detail -> TaxesSheetPage.Overview
            is TaxesSheetPage.Result -> TaxesSheetPage.Detail(page.opened)
        },
        onBack = { if (outcome != null) outcome = null else opened = null },
        // Keyed by identity, so a refreshed invoice updates its open page in place.
        key = {
            when (it) {
                TaxesSheetPage.Overview -> "list"
                is TaxesSheetPage.Detail -> "detail:${it.opened.invoice.id.value}"
                is TaxesSheetPage.Result -> "result:${it.opened.invoice.id.value}"
            }
        },
        slide = SheetPageSlide.HeroExpand,
        header = {
            when (it) {
                TaxesSheetPage.Overview -> listHeader
                // The ticket carries the number, so the header only says where back leads.
                else -> SheetHeaderSpec(title = stringResource(R.string.registry_fees), subtitle = null)
            }
        },
    ) { shown ->
        when (shown) {
            TaxesSheetPage.Overview -> listState.SaveableStateProvider("list") {
                TaxesBody(
                    split = split,
                    syncStatus = syncStatus,
                    onRetry = viewModel::refresh,
                    onOpenDetail = { careerId, invoice -> opened = OpenedInvoice(careerId, invoice) },
                    onSectionChange = { section = it },
                    requestedSection = requestedSection,
                    onSectionRequestHandled = { requestedSection = null },
                    view = view,
                    todo = todo,
                    onShowCareer = viewModel::showCareer,
                )
            }

            is TaxesSheetPage.Detail -> {
                val id = shown.opened.invoice.id
                val live = allInvoices.valueOrNull()?.firstOrNull { it.id == id } ?: shown.opened.invoice
                TaxDetailPage(
                    invoice = live,
                    careerId = shown.opened.careerId,
                    actionInProgress = actionInProgress,
                    paymentsEnabled = !closed,
                    onPay = { askedFor = id; viewModel.payInvoice(id) },
                    onPrintNotice = { askedFor = id; viewModel.printNotice(id) },
                    onPrintReceipt = { askedFor = id; viewModel.printReceipt(id) },
                    onCheckStatus = { askedFor = id; viewModel.checkPaymentStatus(id) },
                )
            }

            is TaxesSheetPage.Result -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                SheetResultPage(outcome = shown.outcome, onDismiss = { outcome = null })
            }
        }
    }
}

/**
 * One page per career, swiped through or picked in the career switch below.
 */
@Composable
private fun TaxesBody(
    split: Loadable<InvoiceSplit>,
    syncStatus: SyncStatus,
    onRetry: () -> Unit,
    onOpenDetail: (CareerId?, TaxInvoice) -> Unit,
    onSectionChange: (TaxFilter) -> Unit,
    requestedSection: TaxFilter?,
    onSectionRequestHandled: () -> Unit,
    view: CareerInView?,
    todo: Map<CareerId, Int>,
    onShowCareer: (CareerId) -> Unit,
) {
    Column(
        modifier = Modifier
            .testTag(TaxesTestTags.ROOT)
            .fillMaxSize(),
    ) {
        SavedDataNotice(SavedData.INVOICES)
        if (view == null) {
            CareerTaxes(
                invoices = null,
                syncStatus = syncStatus,
                onRetry = onRetry,
                onOpenDetail = onOpenDetail,
                onSectionChange = onSectionChange,
                requestedSection = requestedSection,
                onSectionRequestHandled = onSectionRequestHandled,
                view = null,
                inView = true,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            val pager = rememberCareerPagerState(view, onShowCareer)
            CareerPager(pager, Modifier.weight(1f).fillMaxWidth()) { page ->
                CareerTaxes(
                    invoices = remember(split, page.id) { split.valueOrNull()?.of(page.id) },
                    syncStatus = syncStatus,
                    onRetry = onRetry,
                    onOpenDetail = onOpenDetail,
                    onSectionChange = onSectionChange,
                    requestedSection = requestedSection,
                    onSectionRequestHandled = onSectionRequestHandled,
                    view = page,
                    inView = page.id == view.id,
                    modifier = Modifier.fillMaxSize(),
                )
            }
            if (view.several) {
                CareerSwitch(
                    state = pager,
                    todo = todo,
                    modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
                )
            }
        }
    }
}

/**
 * One career's page: the error, loading (held for a beat so quick fetches don't flash it), empty
 * and list states. Only the career in view ([inView]) reports its section to the header and takes
 * a section picked there.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CareerTaxes(
    invoices: CareerInvoices?,
    syncStatus: SyncStatus,
    onRetry: () -> Unit,
    onOpenDetail: (CareerId?, TaxInvoice) -> Unit,
    onSectionChange: (TaxFilter) -> Unit,
    requestedSection: TaxFilter?,
    onSectionRequestHandled: () -> Unit,
    view: CareerInView?,
    inView: Boolean,
    modifier: Modifier = Modifier,
) {
    val failure = syncStatus as? SyncStatus.Failed
    val showLoading = rememberMinDurationLoading(loading = invoices == null)
    val settled = invoices != null && !showLoading
    val own = remember(invoices) { invoices?.own?.groupByFilter() }
    val accountWide = remember(invoices) { invoices?.accountWide?.groupByFilter() }

    CompositionLocalProvider(LocalTaxesCareer provides view?.id) {
        Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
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
                    modifier = Modifier.testTag(TaxesTestTags.STATE_EMPTY),
                )

                invoices.all.isEmpty() -> Box(
                    modifier = Modifier
                        .testTag(TaxesTestTags.STATE_EMPTY)
                        .fillMaxSize()
                        .padding(bottom = 16.dp),
                ) {
                    EmptyState(
                        icon = Icons.AutoMirrored.Outlined.ReceiptLong,
                        title = stringResource(R.string.taxes_empty_title),
                        body = stringResource(R.string.taxes_empty_body),
                    )
                }

                else -> if (view?.several == true) {
                    TaxesMenuFeed(
                        own = own,
                        accountWide = accountWide,
                        onOpenDetail = onOpenDetail,
                        onSectionChange = onSectionChange,
                        requestedSection = requestedSection,
                        onSectionRequestHandled = onSectionRequestHandled,
                        closedView = view.takeIf { it.isClosed },
                        inView = inView,
                    )
                } else {
                    TaxesSingleCareerPager(
                        own = own,
                        accountWide = accountWide,
                        onOpenDetail = onOpenDetail,
                        onSectionChange = onSectionChange,
                        requestedSection = requestedSection,
                        onSectionRequestHandled = onSectionRequestHandled,
                        closedView = view?.takeIf { it.isClosed },
                        inView = inView,
                    )
                }
            }
        }
    }
}

/**
 * Multi-career Da pagare / Pagate list driven by the header filter drop-down, landing on the
 * first section that has anything.
 */
@Composable
private fun TaxesMenuFeed(
    own: Map<TaxFilter, List<TaxInvoice>>,
    accountWide: Map<TaxFilter, List<TaxInvoice>>,
    onOpenDetail: (CareerId?, TaxInvoice) -> Unit,
    onSectionChange: (TaxFilter) -> Unit,
    requestedSection: TaxFilter?,
    onSectionRequestHandled: () -> Unit,
    closedView: CareerInView?,
    inView: Boolean,
) {
    val filters = TaxFilter.entries
    val initialPage = remember(own, accountWide) {
        filters.indexOfFirst { own[it].orEmpty().isNotEmpty() || accountWide[it].orEmpty().isNotEmpty() }
            .coerceAtLeast(0)
    }
    var current by rememberSaveable(closedView?.id) { mutableStateOf(filters[initialPage]) }

    LaunchedEffect(current, inView) { if (inView) onSectionChange(current) }
    LaunchedEffect(requestedSection, inView) {
        val target = requestedSection?.takeIf { inView } ?: return@LaunchedEffect
        current = target
        onSectionRequestHandled()
    }

    // The filter is a menu, not tabs: the body fades through instead of sliding sideways.
    val motion = MaterialTheme.motionScheme

    AnimatedContent(
        targetState = current,
        transitionSpec = {
            (fadeIn(motion.defaultEffectsSpec()) + scaleIn(motion.defaultSpatialSpec(), initialScale = 0.96f)) togetherWith
                fadeOut(motion.fastEffectsSpec())
        },
        contentAlignment = Alignment.TopStart,
        label = "tasse_filter",
        modifier = Modifier
            .testTag(TaxesTestTags.STATE_CONTENT)
            .fillMaxSize(),
    ) { filter ->
        TaxesFilterList(
            filter = filter,
            mine = own[filter].orEmpty(),
            account = accountWide[filter].orEmpty(),
            onOpenDetail = onOpenDetail,
            closedView = closedView,
        )
    }
}

/**
 * Single-career swipeable Da pagare / Pagate pager driven by the classic bottom segmented switch.
 */
@Composable
private fun TaxesSingleCareerPager(
    own: Map<TaxFilter, List<TaxInvoice>>,
    accountWide: Map<TaxFilter, List<TaxInvoice>>,
    onOpenDetail: (CareerId?, TaxInvoice) -> Unit,
    onSectionChange: (TaxFilter) -> Unit,
    requestedSection: TaxFilter?,
    onSectionRequestHandled: () -> Unit,
    closedView: CareerInView?,
    inView: Boolean,
) {
    val filters = TaxFilter.entries
    val initialPage = remember(own, accountWide) {
        filters.indexOfFirst { own[it].orEmpty().isNotEmpty() || accountWide[it].orEmpty().isNotEmpty() }
            .coerceAtLeast(0)
    }
    val pagerState = rememberPagerState(initialPage = initialPage) { filters.size }
    val scope = rememberCoroutineScope()
    val flingBehavior = PagerDefaults.flingBehavior(
        state = pagerState,
        snapAnimationSpec = tween(durationMillis = 350, easing = FastOutSlowInEasing),
    )

    LaunchedEffect(pagerState.targetPage, inView) {
        if (inView) onSectionChange(filters[pagerState.targetPage])
    }
    LaunchedEffect(requestedSection, inView) {
        val target = requestedSection?.takeIf { inView } ?: return@LaunchedEffect
        pagerState.scrollToPage(filters.indexOf(target))
        onSectionRequestHandled()
    }

    Column(
        modifier = Modifier
            .testTag(TaxesTestTags.STATE_CONTENT)
            .fillMaxSize(),
    ) {
        HorizontalPager(
            state = pagerState,
            flingBehavior = flingBehavior,
            overscrollEffect = null,
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            verticalAlignment = Alignment.Top,
        ) { page ->
            val filter = filters[page]
            TaxesFilterList(
                filter = filter,
                mine = own[filter].orEmpty(),
                account = accountWide[filter].orEmpty(),
                onOpenDetail = onOpenDetail,
                closedView = closedView,
            )
        }

        Box(
            modifier = Modifier
                .testTag(TaxesTestTags.FILTER)
                .fillMaxWidth()
                .padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp)
                .background(MaterialTheme.colorScheme.surfaceContainerHigh, RoundedCornerShape(100)),
        ) {
            SegmentedSwitch(
                options = filters,
                selected = filters[pagerState.targetPage],
                onSelected = { filter ->
                    scope.launch { pagerState.animateScrollToPage(filters.indexOf(filter)) }
                },
                label = { it.label() },
            )
        }
    }
}

@Composable
private fun TaxesFilterList(
    filter: TaxFilter,
    mine: List<TaxInvoice>,
    account: List<TaxInvoice>,
    onOpenDetail: (CareerId?, TaxInvoice) -> Unit,
    closedView: CareerInView?,
) {
    if (mine.isEmpty() && account.isEmpty()) {
        Box(modifier = Modifier.fillMaxSize()) {
            if (closedView != null) {
                EmptyState(
                    icon = filter.emptyIcon(),
                    title = closedCareerTitle(closedView),
                    body = stringResource(R.string.taxes_closed),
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
            items(items = mine, key = { "${filter.name}_${it.id.value}" }) { invoice ->
                HeroInvoiceCard(invoice = invoice, onOpenDetail = onOpenDetail)
            }
            if (account.isNotEmpty()) {
                item(key = "${filter.name}_account") {
                    AccountWideLabel(modifier = Modifier.testTag(TaxesTestTags.ACCOUNT_WIDE))
                }
                items(items = account, key = { "${filter.name}_${it.id.value}" }) { invoice ->
                    HeroInvoiceCard(invoice = invoice, onOpenDetail = onOpenDetail)
                }
            }
        }
    }
}

@Composable
private fun HeroInvoiceCard(
    invoice: TaxInvoice,
    onOpenDetail: (CareerId?, TaxInvoice) -> Unit,
) {
    val careerId = LocalTaxesCareer.current
    InvoiceTicket(
        invoice = invoice,
        onClick = { onOpenDetail(careerId, invoice) },
        modifier = Modifier
            .testTag(TaxesTestTags.invoiceCard(invoice.id.value))
            .invoiceTicketHero(careerId, invoice.id, detail = false),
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
