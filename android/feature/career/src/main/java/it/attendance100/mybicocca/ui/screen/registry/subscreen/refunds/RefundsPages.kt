package it.attendance100.mybicocca.ui.screen.registry.subscreen.refunds

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.outlined.Notes
import androidx.compose.material.icons.automirrored.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.CurrencyExchange
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Event
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Tag
import androidx.compose.material.icons.outlined.Verified
import androidx.compose.material.icons.rounded.HourglassBottom
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.fillSheetState
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.domain.model.tax.InvoiceId
import it.attendance100.mybicocca.domain.model.tax.Refund
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.button.SheetFilterDropdown
import it.attendance100.mybicocca.ui.component.button.SheetHeaderActions
import it.attendance100.mybicocca.ui.component.career.CareerPager
import it.attendance100.mybicocca.ui.component.career.CareerSwitch
import it.attendance100.mybicocca.ui.component.career.ClosedCareerMessage
import it.attendance100.mybicocca.ui.component.career.closedCareerSubtitle
import it.attendance100.mybicocca.ui.component.career.closedCareerTitle
import it.attendance100.mybicocca.ui.component.career.rememberCareerPagerState
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.component.feedback.SavedDataNotice
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.input.SegmentedSwitch
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.component.screen.LoadAfterSignIn
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.TaxesViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.formatEuro
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.formatTaxDate
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.taxFriendlyMessage
import it.attendance100.mybicocca.ui.theme.accentText
import kotlinx.coroutines.launch

/** Filter tabs splitting the Rimborsi list between pending payouts and credited refunds. */
private enum class RefundFilter {
    Processing,
    Refunded,
}

private fun List<Refund>.groupByFilter(): Map<RefundFilter, List<Refund>> = mapOf(
    RefundFilter.Processing to filter { !it.refunded },
    RefundFilter.Refunded to filter { it.refunded },
)

/**
 * The Rimborsi sheet's data for the career in view: [refunds] once both the refunds and the
 * invoice owners (from [TaxesViewModel]) have loaded, else null with [failure] when either fetch
 * failed first.
 */
data class RefundsState(
    val view: CareerInView?,
    val refunds: CareerRefunds?,
    val failure: Throwable?,
    private val list: List<Refund>?,
    private val owners: Map<InvoiceId, CareerId>?,
) {
    /** What [careerId]'s page lists, once both fetches have landed. */
    fun of(careerId: CareerId): CareerRefunds? =
        if (list == null || owners == null) null else list.forCareer(careerId, owners)
}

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
    return RefundsState(view, refunds, failure, list, owners)
}

/**
 * Root page of the Rimborsi sheet, in the same dual-layout modal language as Tasse and Esiti:
 * - For single-career accounts: swipeable `In lavorazione` / `Rimborsati` pager driven by a
 *   pinned bottom [SegmentedSwitch].
 * - For multi-career accounts: header [SheetFilterDropdown] (`In lavorazione` / `Rimborsati`)
 *   paired with [CareerPager] and [CareerSwitch] at the foot.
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
    LoadAfterSignIn(AccountService.ESSE3) {
        viewModel.refresh()
        taxesViewModel.refresh()
    }

    val refunds = state.refunds
    val grouped = remember(refunds) { refunds?.all?.groupByFilter() }
    val closed = state.view?.isClosed == true
    val several = state.view?.several == true

    var section by remember { mutableStateOf(RefundFilter.Processing) }
    var requestedSection by remember { mutableStateOf<RefundFilter?>(null) }

    SheetPage(
        header = SheetHeaderSpec(
            title = stringResource(R.string.registry_refunds),
            subtitle = refunds?.let { if (closed) closedCareerSubtitle() else refundsHeaderSubtitle(it.all) },
            trailing = if (refunds != null && several && refunds.all.isNotEmpty()) {
                {
                    SheetHeaderActions {
                        SheetFilterDropdown(
                            options = RefundFilter.entries,
                            selected = section,
                            onSelect = { requestedSection = it },
                            label = { it.label() },
                            count = { grouped?.get(it).orEmpty().size },
                            modifier = Modifier.testTag(RefundsTestTags.FILTER),
                        )
                    }
                }
            } else {
                null
            },
        ),
    ) {
        RefundsListBody(
            state = state,
            onRetry = {
                viewModel.refresh()
                if (taxesViewModel.invoiceSplit.value !is Loadable.Loaded) taxesViewModel.refresh()
            },
            onOpenDetail = { onOpenDetail(it.refundKey()) },
            onSectionChange = { section = it },
            requestedSection = requestedSection,
            onSectionRequestHandled = { requestedSection = null },
            view = state.view,
            onShowCareer = viewModel::showCareer,
        )
    }
}

@Composable
private fun refundsHeaderSubtitle(refunds: List<Refund>): String {
    if (refunds.isEmpty()) return stringResource(R.string.refunds_empty_title)
    val total =
        if (refunds.size == 1) stringResource(R.string.registry_refund_one) else stringResource(
            R.string.registry_refund_many,
            refunds.size,
        )
    val pending = refunds.count { !it.refunded }
    return if (pending == 0) total else stringResource(
        R.string.registry_refund_pending_suffix,
        total,
        pending,
    )
}

/**
 * One page per career when the account has several careers, or the single career's swipeable
 * filter pager directly.
 */
@Composable
private fun RefundsListBody(
    state: RefundsState,
    onRetry: () -> Unit,
    onOpenDetail: (Refund) -> Unit,
    onSectionChange: (RefundFilter) -> Unit,
    requestedSection: RefundFilter?,
    onSectionRequestHandled: () -> Unit,
    view: CareerInView?,
    onShowCareer: (CareerId) -> Unit,
) {
    Column(
        modifier = Modifier
            .testTag(RefundsTestTags.ROOT)
            .fillSheetPage(),
    ) {
        SavedDataNotice(SavedData.REFUNDS)
        if (view == null) {
            CareerRefundsList(
                refunds = null,
                failure = state.failure,
                onRetry = onRetry,
                onOpenDetail = onOpenDetail,
                onSectionChange = onSectionChange,
                requestedSection = requestedSection,
                onSectionRequestHandled = onSectionRequestHandled,
                view = null,
                inView = true,
            )
        } else {
            val pager = rememberCareerPagerState(view, onShowCareer)
            CareerPager(pager, modifier = Modifier.sheetBodyWeight(this).fillMaxWidth()) { page ->
                CareerRefundsList(
                    refunds = remember(state, page.id) { state.of(page.id) },
                    failure = state.failure,
                    onRetry = onRetry,
                    onOpenDetail = onOpenDetail,
                    onSectionChange = onSectionChange,
                    requestedSection = requestedSection,
                    onSectionRequestHandled = onSectionRequestHandled,
                    view = page,
                    inView = page.id == view.id,
                )
            }
            if (view.several) {
                CareerSwitch(
                    state = pager,
                    modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
                )
            }
        }
    }
}

/**
 * One career's refunds: error, loading (held for a beat), empty, or split into `In lavorazione`
 * and `Rimborsati`.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CareerRefundsList(
    refunds: CareerRefunds?,
    failure: Throwable?,
    onRetry: () -> Unit,
    onOpenDetail: (Refund) -> Unit,
    onSectionChange: (RefundFilter) -> Unit,
    requestedSection: RefundFilter?,
    onSectionRequestHandled: () -> Unit,
    view: CareerInView?,
    inView: Boolean,
) {
    val showLoading = rememberMinDurationLoading(loading = refunds == null)
    val settled = refunds != null && !showLoading
    val grouped = remember(refunds) { refunds?.all?.groupByFilter() }

    Column(Modifier.fillSheetPage()) {
        when {
            failure != null && refunds == null -> Box(
                modifier = Modifier
                    .fillSheetState()
                    .testTag(RefundsTestTags.STATE_ERROR),
                contentAlignment = Alignment.Center,
            ) {
                val haptic = rememberHapticManager()
                SheetMessage(
                    icon = Icons.Outlined.CloudOff,
                    title = stringResource(R.string.refunds_loading_failed),
                    body = stringResource(failure.taxFriendlyMessage()),
                    action = { RetryButton(onClick = { haptic.tap(); onRetry() }) },
                )
            }

            refunds == null || grouped == null || !settled -> Box(
                modifier = Modifier
                    .fillSheetState()
                    .testTag(RefundsTestTags.STATE_LOADING),
                contentAlignment = Alignment.Center,
            ) {
                SheetLoadingIndicator(label = stringResource(R.string.refunds_loading))
            }

            refunds.all.isEmpty() && view?.isClosed == true -> ClosedCareerMessage(
                view = view,
                icon = Icons.Outlined.CurrencyExchange,
                body = stringResource(R.string.refunds_closed),
                modifier = Modifier
                    .fillSheetPage()
                    .testTag(RefundsTestTags.STATE_EMPTY),
            )

            refunds.all.isEmpty() -> Box(
                modifier = Modifier
                    .testTag(RefundsTestTags.STATE_EMPTY)
                    .fillSheetPage()
                    .padding(bottom = 16.dp),
            ) {
                EmptyState(
                    icon = Icons.Outlined.CurrencyExchange,
                    title = stringResource(R.string.refunds_empty_title),
                    body = stringResource(R.string.refunds_empty_body),
                )
            }

            view?.several == true -> RefundsMenuFeed(
                grouped = grouped,
                onOpenDetail = onOpenDetail,
                onSectionChange = onSectionChange,
                requestedSection = requestedSection,
                onSectionRequestHandled = onSectionRequestHandled,
                closedView = view.takeIf { it.isClosed },
                inView = inView,
            )

            else -> RefundsSingleCareerPager(
                grouped = grouped,
                onOpenDetail = onOpenDetail,
                onSectionChange = onSectionChange,
                closedView = view?.takeIf { it.isClosed },
                inView = inView,
            )
        }
    }
}

/** Multi-career feed driven by the header filter drop-down. */
@Composable
private fun RefundsMenuFeed(
    grouped: Map<RefundFilter, List<Refund>>,
    onOpenDetail: (Refund) -> Unit,
    onSectionChange: (RefundFilter) -> Unit,
    requestedSection: RefundFilter?,
    onSectionRequestHandled: () -> Unit,
    closedView: CareerInView?,
    inView: Boolean,
) {
    val filters = RefundFilter.entries
    val initialPage = remember(grouped) {
        filters.indexOfFirst { grouped[it].orEmpty().isNotEmpty() }.coerceAtLeast(0)
    }
    var current by rememberSaveable(closedView?.id) { mutableStateOf(filters[initialPage]) }

    LaunchedEffect(current, inView) { if (inView) onSectionChange(current) }
    LaunchedEffect(requestedSection, inView) {
        val target = requestedSection?.takeIf { inView } ?: return@LaunchedEffect
        current = target
        onSectionRequestHandled()
    }

    val motion = MaterialTheme.motionScheme
    AnimatedContent(
        targetState = current,
        transitionSpec = {
            (fadeIn(motion.defaultEffectsSpec()) + scaleIn(motion.defaultSpatialSpec(), initialScale = 0.96f)) togetherWith
                fadeOut(motion.fastEffectsSpec())
        },
        contentAlignment = Alignment.TopStart,
        label = "refunds_filter",
        modifier = Modifier
            .testTag(RefundsTestTags.STATE_CONTENT)
            .fillSheetPage(),
    ) { filter ->
        RefundsFilterList(
            filter = filter,
            items = grouped[filter].orEmpty(),
            onOpenDetail = onOpenDetail,
            closedView = closedView,
        )
    }
}

/** Single-career swipeable `In lavorazione` / `Rimborsati` pager with pinned bottom switch. */
@Composable
private fun RefundsSingleCareerPager(
    grouped: Map<RefundFilter, List<Refund>>,
    onOpenDetail: (Refund) -> Unit,
    onSectionChange: (RefundFilter) -> Unit,
    closedView: CareerInView?,
    inView: Boolean,
) {
    val filters = RefundFilter.entries
    val initialPage = remember(grouped) {
        filters.indexOfFirst { grouped[it].orEmpty().isNotEmpty() }.coerceAtLeast(0)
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

    Column(
        modifier = Modifier
            .testTag(RefundsTestTags.STATE_CONTENT)
            .fillSheetPage(),
    ) {
        HorizontalPager(
            state = pagerState,
            flingBehavior = flingBehavior,
            overscrollEffect = null,
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth(),
            verticalAlignment = Alignment.Top,
        ) { page ->
            val filter = filters[page]
            RefundsFilterList(
                filter = filter,
                items = grouped[filter].orEmpty(),
                onOpenDetail = onOpenDetail,
                closedView = closedView,
            )
        }

        Box(
            modifier = Modifier
                .testTag(RefundsTestTags.FILTER)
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
private fun RefundsFilterList(
    filter: RefundFilter,
    items: List<Refund>,
    onOpenDetail: (Refund) -> Unit,
    closedView: CareerInView?,
) {
    if (items.isEmpty()) {
        Box(modifier = Modifier.fillSheetPage()) {
            if (closedView != null) {
                EmptyState(
                    icon = filter.emptyIcon(),
                    title = closedCareerTitle(closedView),
                    body = stringResource(R.string.refunds_closed),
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
                .fillSheetPage()
                .padding(horizontal = 16.dp)
                .sheetScrollClip(aboveFooter = true),
            contentPadding = PaddingValues(top = 4.dp, bottom = 12.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            refundRows(items, onOpenDetail)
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

/**
 * Segmented M3E group row: 28dp corners cap the group's ends, 6dp where rows touch. An
 * expressive status-shaped polygon tile leads, the amount + academic year follow, and a chevron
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
    val tileColor = if (refund.refunded) scheme.primaryContainer else scheme.secondaryContainer
    val tileTint = if (refund.refunded) scheme.onPrimaryContainer else scheme.onSecondaryContainer
    val tileShape = if (refund.refunded) {
        MaterialShapes.Cookie9Sided.toShape()
    } else {
        MaterialShapes.Clover4Leaf.toShape()
    }
    val tileIcon = if (refund.refunded) Icons.Outlined.CurrencyExchange else Icons.Rounded.HourglassBottom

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
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(tileShape)
                    .background(tileColor),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = tileIcon,
                    contentDescription = null,
                    tint = tileTint,
                    modifier = Modifier.size(21.dp),
                )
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
                val subtitle = listOfNotNull(
                    refund.description?.takeIf { it.isNotBlank() },
                    refund.academicYearLabel()?.let { stringResource(R.string.refunds_academic_year, it) },
                ).firstOrNull()
                if (subtitle != null) {
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Icon(
                imageVector = Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                contentDescription = null,
                tint = scheme.onSurfaceVariant,
            )
        }
    }
}

/**
 * Material 3 Expressive refund detail page hosted inside the Rimborsi sheet pager:
 * - An expressive amount & status seal hero card with a status-shaped [MaterialShapes] medallion,
 *   corner polygon watermark, bold euro total, status pill, and quick context chips.
 * - A 4-stage payout chronology timeline (emission -> processing -> payment -> credit) that
 *   highlights completed dates and shows pending steps while a refund is in progress.
 * - Connected segmented detail rows (22dp outer / 6dp inner corners, 2dp gaps) with per-field
 *   icons and an editorial note callout.
 */
@Composable
fun RefundDetailPage(
    refund: Refund,
    modifier: Modifier = Modifier,
) {
    val detailFacts = buildList {
        refund.description?.takeIf { it.isNotBlank() }?.let {
            add(RefundFact(Icons.Outlined.Description, stringResource(R.string.refunds_description), it))
        }
        refund.reasonCode?.takeIf { it.isNotBlank() }?.let {
            add(RefundFact(Icons.Outlined.Tag, stringResource(R.string.refunds_reason_code), it))
        }
        refund.mandateNumber?.takeIf { it.isNotBlank() }?.let {
            add(RefundFact(Icons.AutoMirrored.Outlined.ReceiptLong, stringResource(R.string.refunds_mandate_number), it))
        }
        refund.collectedBy?.takeIf { it.isNotBlank() }?.let {
            add(RefundFact(Icons.Outlined.AccountBalanceWallet, stringResource(R.string.refunds_collected_by), it))
        }
    }

    val timelineSteps = buildRefundTimeline(refund)

    LazyColumn(
        modifier = modifier
            .fillSheetPage()
            .padding(horizontal = 16.dp)
            .sheetScrollClip(),
        contentPadding = PaddingValues(top = 4.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        item(key = "hero") {
            RefundHeroCard(refund = refund)
        }

        if (timelineSteps.isNotEmpty()) {
            item(key = "timeline") {
                RefundTimelineSection(steps = timelineSteps)
            }
        }

        if (detailFacts.isNotEmpty()) {
            item(key = "details") {
                RefundDetailsSection(facts = detailFacts)
            }
        }

        refund.note?.takeIf { it.isNotBlank() }?.let { note ->
            item(key = "note") {
                RefundNoteCallout(note = note)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun RefundHeroCard(refund: Refund) {
    val scheme = MaterialTheme.colorScheme
    val medallionShape = if (refund.refunded) {
        MaterialShapes.Cookie9Sided.toShape()
    } else {
        MaterialShapes.Clover4Leaf.toShape()
    }
    val medallionBg = if (refund.refunded) scheme.primaryContainer else scheme.secondaryContainer
    val medallionFg = if (refund.refunded) scheme.onPrimaryContainer else scheme.onSecondaryContainer
    val watermarkShape = MaterialShapes.Cookie12Sided.toShape()

    Surface(
        shape = RoundedCornerShape(28.dp),
        color = scheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Box(modifier = Modifier.fillMaxWidth()) {
            Box(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .offset(x = 34.dp, y = (-34).dp)
                    .size(136.dp)
                    .clip(watermarkShape)
                    .background(scheme.primary.copy(alpha = 0.07f)),
            )

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RefundHeroPill(
                        icon = if (refund.refunded) Icons.Outlined.Verified else Icons.Rounded.HourglassBottom,
                        label = stringResource(
                            if (refund.refunded) R.string.refunds_status_refunded
                            else R.string.refunds_status_processing,
                        ),
                        containerColor = if (refund.refunded) scheme.tertiaryContainer else scheme.secondaryContainer,
                        contentColor = if (refund.refunded) scheme.onTertiaryContainer else scheme.onSecondaryContainer,
                    )
                    refund.academicYearLabel()?.let { year ->
                        RefundHeroPill(
                            icon = Icons.Outlined.CalendarToday,
                            label = year,
                            containerColor = scheme.surfaceContainerHighest,
                            contentColor = scheme.onSurfaceVariant,
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier
                            .size(70.dp)
                            .clip(medallionShape)
                            .background(medallionBg),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = if (refund.refunded) Icons.Outlined.CurrencyExchange else Icons.Rounded.HourglassBottom,
                            contentDescription = null,
                            tint = medallionFg,
                            modifier = Modifier.size(30.dp),
                        )
                    }

                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Text(
                            text = stringResource(R.string.refunds_amount_label),
                            fontSize = 10.sp,
                            fontWeight = FontWeight.ExtraBold,
                            letterSpacing = 0.8.sp,
                            color = scheme.accentText(),
                        )
                        Text(
                            text = refund.amount?.let { formatEuro(it) } ?: "—",
                            style = MaterialTheme.typography.displaySmallEmphasized,
                            fontWeight = FontWeight.Bold,
                            color = scheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        refund.description?.takeIf { it.isNotBlank() }?.let { desc ->
                            Text(
                                text = desc,
                                style = MaterialTheme.typography.bodySmall,
                                color = scheme.onSurfaceVariant,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }

                val quickChips = buildList {
                    refund.reasonCode?.takeIf { it.isNotBlank() }?.let {
                        add(Icons.Outlined.Tag to "${stringResource(R.string.refunds_reason_code)}: $it")
                    }
                    refund.mandateNumber?.takeIf { it.isNotBlank() }?.let {
                        add(Icons.AutoMirrored.Outlined.ReceiptLong to "${stringResource(R.string.refunds_mandate_number)} $it")
                    }
                }
                if (quickChips.isNotEmpty()) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        quickChips.forEach { (icon, text) ->
                            Row(
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(scheme.surfaceContainer)
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(
                                    imageVector = icon,
                                    contentDescription = null,
                                    tint = scheme.primary,
                                    modifier = Modifier.size(14.dp),
                                )
                                Text(
                                    text = text,
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = scheme.onSurface,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RefundHeroPill(
    icon: ImageVector,
    label: String,
    containerColor: Color,
    contentColor: Color,
) {
    Row(
        modifier = Modifier
            .clip(CircleShape)
            .background(containerColor)
            .padding(horizontal = 10.dp, vertical = 5.dp),
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = contentColor,
            modifier = Modifier.size(14.dp),
        )
        Text(
            text = label.uppercase(),
            fontSize = 10.sp,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = 0.6.sp,
            color = contentColor,
        )
    }
}

private data class RefundTimelineStep(
    val label: String,
    val dateLabel: String?,
    val completed: Boolean,
)

@Composable
private fun buildRefundTimeline(refund: Refund): List<RefundTimelineStep> {
    val allStages = listOf(
        RefundTimelineStep(
            label = stringResource(R.string.refunds_issue_date),
            dateLabel = refund.issueDate?.formatTaxDate(),
            completed = refund.issueDate != null,
        ),
        RefundTimelineStep(
            label = stringResource(R.string.refunds_processing_date),
            dateLabel = refund.processingDate?.formatTaxDate(),
            completed = refund.processingDate != null,
        ),
        RefundTimelineStep(
            label = stringResource(R.string.refunds_payment_date),
            dateLabel = refund.paymentDate?.formatTaxDate(),
            completed = refund.paymentDate != null,
        ),
        RefundTimelineStep(
            label = stringResource(R.string.refunds_credit_date),
            dateLabel = refund.creditDate?.formatTaxDate(),
            completed = refund.creditDate != null || refund.refunded,
        ),
    )
    return if (refund.refunded) {
        allStages.filter { it.dateLabel != null }
    } else if (allStages.any { it.dateLabel != null }) {
        allStages
    } else {
        emptyList()
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun RefundTimelineSection(steps: List<RefundTimelineStep>) {
    val scheme = MaterialTheme.colorScheme
    val pendingLabel = stringResource(R.string.refunds_status_pending_step)

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        RefundSectionTitle(
            icon = Icons.Outlined.Event,
            title = stringResource(R.string.refunds_section_timeline),
        )
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.surfaceContainer,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 16.dp)) {
                steps.forEachIndexed { index, step ->
                    val isLast = index == steps.lastIndex
                    val nextCompleted = steps.getOrNull(index + 1)?.completed == true
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(IntrinsicSize.Min),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            modifier = Modifier.width(16.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .padding(top = 4.dp)
                                    .size(12.dp)
                                    .clip(CircleShape)
                                    .then(
                                        if (step.completed) {
                                            Modifier.background(scheme.primary)
                                        } else {
                                            Modifier
                                                .background(scheme.surfaceContainer)
                                                .border(2.dp, scheme.outlineVariant, CircleShape)
                                        },
                                    ),
                            )
                            if (!isLast) {
                                Box(
                                    modifier = Modifier
                                        .width(2.dp)
                                        .weight(1f)
                                        .padding(vertical = 4.dp)
                                        .background(
                                            if (step.completed && nextCompleted) scheme.primary.copy(alpha = 0.55f)
                                            else scheme.outlineVariant,
                                        ),
                                )
                            }
                        }
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .padding(bottom = if (isLast) 0.dp else 14.dp),
                            verticalArrangement = Arrangement.spacedBy(1.dp),
                        ) {
                            Text(
                                text = step.label,
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = scheme.onSurfaceVariant,
                            )
                            Text(
                                text = step.dateLabel ?: pendingLabel,
                                style = MaterialTheme.typography.bodyLarge,
                                fontWeight = if (step.completed) FontWeight.SemiBold else FontWeight.Normal,
                                color = if (step.completed) scheme.onSurface else scheme.onSurfaceVariant.copy(alpha = 0.7f),
                            )
                        }
                    }
                }
            }
        }
    }
}

private data class RefundFact(
    val icon: ImageVector,
    val label: String,
    val value: String,
)

@Composable
private fun RefundDetailsSection(facts: List<RefundFact>) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        RefundSectionTitle(
            icon = Icons.Outlined.Info,
            title = stringResource(R.string.refunds_section_details),
        )
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            facts.forEachIndexed { index, fact ->
                val isFirst = index == 0
                val isLast = index == facts.lastIndex
                Surface(
                    shape = RoundedCornerShape(
                        topStart = if (isFirst) 22.dp else 6.dp,
                        topEnd = if (isFirst) 22.dp else 6.dp,
                        bottomStart = if (isLast) 22.dp else 6.dp,
                        bottomEnd = if (isLast) 22.dp else 6.dp,
                    ),
                    color = scheme.surfaceContainer,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(36.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(scheme.surfaceContainerHighest),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                imageVector = fact.icon,
                                contentDescription = null,
                                tint = scheme.onSurfaceVariant,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Text(
                                text = fact.label,
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = scheme.onSurfaceVariant,
                            )
                            Text(
                                text = fact.value,
                                style = MaterialTheme.typography.bodyLarge,
                                fontWeight = FontWeight.Medium,
                                color = scheme.onSurface,
                            )
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun RefundNoteCallout(note: String) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        RefundSectionTitle(
            icon = Icons.AutoMirrored.Outlined.Notes,
            title = stringResource(R.string.refunds_note),
        )
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.secondaryContainer.copy(alpha = 0.6f),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                modifier = Modifier.padding(16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.Top,
            ) {
                Box(
                    modifier = Modifier
                        .size(34.dp)
                        .clip(MaterialShapes.Cookie6Sided.toShape())
                        .background(scheme.secondaryContainer),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Outlined.Notes,
                        contentDescription = null,
                        tint = scheme.onSecondaryContainer,
                        modifier = Modifier.size(18.dp),
                    )
                }
                Text(
                    text = note,
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSecondaryContainer,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun RefundSectionTitle(icon: ImageVector, title: String) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier.padding(horizontal = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(26.dp)
                .clip(CircleShape)
                .background(scheme.primaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = scheme.onPrimaryContainer,
                modifier = Modifier.size(15.dp),
            )
        }
        Text(
            text = title,
            style = MaterialTheme.typography.titleSmallEmphasized,
            color = scheme.onSurface,
        )
    }
}

@Composable
private fun RefundFilter.label(): String = stringResource(
    when (this) {
        RefundFilter.Processing -> R.string.refunds_filter_processing
        RefundFilter.Refunded -> R.string.refunds_filter_refunded
    },
)

private fun RefundFilter.emptyIcon(): ImageVector = when (this) {
    RefundFilter.Processing -> Icons.Rounded.HourglassBottom
    RefundFilter.Refunded -> Icons.Outlined.CurrencyExchange
}

@Composable
private fun RefundFilter.emptyTitle(): String = stringResource(
    when (this) {
        RefundFilter.Processing -> R.string.refunds_empty_processing_title
        RefundFilter.Refunded -> R.string.refunds_empty_refunded_title
    },
)

@Composable
private fun RefundFilter.emptyBody(): String = stringResource(
    when (this) {
        RefundFilter.Processing -> R.string.refunds_empty_processing_body
        RefundFilter.Refunded -> R.string.refunds_empty_refunded_body
    },
)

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
