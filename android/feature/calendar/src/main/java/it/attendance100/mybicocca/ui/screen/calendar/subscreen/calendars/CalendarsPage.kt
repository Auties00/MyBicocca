package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.DriveFileRenameOutline
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material.icons.outlined.IosShare
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.calendar.AccountCalendarGroup
import it.attendance100.mybicocca.domain.model.calendar.CalendarGroupNode
import it.attendance100.mybicocca.domain.model.calendar.CalendarGroupVisibility
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarLayer
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.domain.model.calendar.CareerCalendarGroup
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarKind
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarNode
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.ui.component.button.SheetHeaderActions
import it.attendance100.mybicocca.ui.component.button.SheetIconAction
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import kotlinx.coroutines.launch
import kotlin.math.roundToInt
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.ui.component.modal.fillSheetState
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight

/** What the rows and account tabs of the calendar editor do. */
class CalendarsActions(
    val onToggleAccount: () -> Unit,
    val onToggleGroup: (CalendarGroupNode) -> Unit,
    val onSetVisible: (CalendarLayer, Boolean) -> Unit,
    val onSetCollapsed: (CalendarScope, Boolean) -> Unit,
    val onOpenLayer: (CalendarLayer) -> Unit,
    val onManageCourses: (CareerId) -> Unit,
    val onShare: (CalendarScope) -> Unit,
    val onExport: (List<CalendarId>) -> Unit,
    val onRename: (String) -> Unit,
    val onDelete: (String) -> Unit,
)

/** One account tab in the footer: the student's own account or an imported shared calendar. */
private sealed interface AccountTab {
    val scope: CalendarScope
    val title: String
    val visibility: CalendarGroupVisibility
    val active: Boolean get() = visibility != CalendarGroupVisibility.NONE

    data class Account(
        val group: AccountCalendarGroup,
        val programmes: List<ExternalCalendarNode>,
    ) : AccountTab {
        override val scope: CalendarScope get() = group.scope
        override val title: String get() = group.name
        override val visibility: CalendarGroupVisibility
            get() {
                val all = group.allLayers + programmes.flatMap { it.layers }
                val shown = all.count { it.visible }
                return when {
                    all.isEmpty() || shown == all.size -> CalendarGroupVisibility.ALL
                    shown == 0 -> CalendarGroupVisibility.NONE
                    else -> CalendarGroupVisibility.SOME
                }
            }
    }

    data class Imported(val node: ExternalCalendarNode) : AccountTab {
        override val scope: CalendarScope get() = node.scope
        override val title: String get() = node.calendar.name
        override val visibility: CalendarGroupVisibility get() = node.visibility
    }
}

/**
 * The calendar editor sheet ([SheetRoute.Calendars]): split strictly by account across a swipeable
 * pager with a pill switch at the foot (the student's own account first, followed by imported
 * friends' shared calendars). Followed external programmes ([ExternalCalendarKind.PROGRAMME]) live
 * inside the student's own account right alongside their careers. Tapping a source picks its
 * colour; long pressing a section, row, or footer account tab opens its actions (sharing lives at
 * the account level only). Following another programme or importing a shared calendar opens from
 * the circular "+" action in the sheet header ([CalendarsAddPage]).
 */
@Composable
fun CalendarsPage(
    tree: CalendarTree?,
    lessonCounts: Map<CareerId, Int>,
    actions: CalendarsActions,
    onAdd: () -> Unit = {},
) {
    Column(modifier = Modifier.fillSheetPage()) {
        if (tree == null) {
            SheetLoadingIndicator(
                label = stringResource(R.string.common_loading),
                modifier = Modifier.fillSheetState(),
            )
        } else {
            CalendarsPagerBody(tree = tree, lessonCounts = lessonCounts, actions = actions, onAdd = onAdd)
        }
    }
}

@Composable
private fun CalendarsPagerBody(
    tree: CalendarTree,
    lessonCounts: Map<CareerId, Int>,
    actions: CalendarsActions,
    onAdd: () -> Unit,
) {
    val programmeCalendars = remember(tree) { tree.externalCalendars.filter { it.calendar.kind == ExternalCalendarKind.PROGRAMME } }
    val importedCalendars = remember(tree) { tree.externalCalendars.filter { it.calendar.kind == ExternalCalendarKind.IMPORTED } }
    val tabs = remember(tree, programmeCalendars, importedCalendars) {
        buildList {
            add(AccountTab.Account(tree.account, programmeCalendars))
            importedCalendars.forEach { add(AccountTab.Imported(it)) }
        }
    }
    val pagerState = rememberPagerState(initialPage = 0) { tabs.size }
    val coroutineScope = rememberCoroutineScope()

    LaunchedEffect(tabs.size) {
        if (pagerState.currentPage >= tabs.size && tabs.isNotEmpty()) {
            pagerState.scrollToPage(tabs.lastIndex)
        }
    }

    var knownCalendarIds by remember { mutableStateOf(tree.externalCalendars.mapTo(HashSet()) { it.calendar.id }) }
    LaunchedEffect(tree.externalCalendars) {
        val currentIds = tree.externalCalendars.mapTo(HashSet()) { it.calendar.id }
        val added = tree.externalCalendars.lastOrNull { it.calendar.id !in knownCalendarIds }
        knownCalendarIds = currentIds
        if (added != null) {
            val targetIndex = when (added.calendar.kind) {
                ExternalCalendarKind.PROGRAMME -> 0
                ExternalCalendarKind.IMPORTED -> tabs.indexOfFirst { (it as? AccountTab.Imported)?.node?.calendar?.id == added.calendar.id }
            }
            if (targetIndex >= 0) {
                pagerState.animateScrollToPage(targetIndex, animationSpec = AccountSnap)
            }
        }
    }

    Column(modifier = Modifier.fillSheetPage()) {
        HorizontalPager(
            state = pagerState,
            modifier = Modifier
                .fillMaxWidth()
                .sheetBodyWeight(this)
                .testTag(CalendarsTestTags.LIST),
            verticalAlignment = Alignment.Top,
            userScrollEnabled = tabs.size > 1,
            flingBehavior = PagerDefaults.flingBehavior(state = pagerState, snapAnimationSpec = AccountSnap),
            overscrollEffect = null,
            key = { index -> tabs.getOrNull(index)?.scope?.key ?: index },
        ) { index ->
            val tab = tabs.getOrNull(index) ?: return@HorizontalPager
            Box(Modifier.fillMaxWidth().nestedScroll(KeepHorizontalScroll)) {
                LazyColumn(
                    modifier = Modifier.fillMaxWidth(),
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    when (tab) {
                        is AccountTab.Account -> item(key = "account", contentType = "account") {
                            AccountCard(
                                account = tab.group,
                                programmes = tab.programmes,
                                lessonCounts = lessonCounts,
                                actions = actions,
                            )
                        }
                        is AccountTab.Imported -> item(key = "external-${tab.node.calendar.id}", contentType = "imported") {
                            ImportedAccountCard(node = tab.node, actions = actions)
                        }
                    }
                }
            }
        }

        if (tabs.size > 1) {
            CalendarAccountSwitch(
                tabs = tabs,
                pagerState = pagerState,
                actions = actions,
                onSelect = { index ->
                    coroutineScope.launch {
                        pagerState.animateScrollToPage(index, animationSpec = AccountSnap)
                    }
                },
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 24.dp),
            )
        } else {
            AddCalendarFooterButton(
                onClick = onAdd,
                modifier = Modifier
                    .padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 24.dp)
                    .testTag(CalendarsTestTags.ADD),
            )
        }
    }
}

/** Pinned brand CTA shown at the foot of [CalendarsPage] when only one account section exists. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun AddCalendarFooterButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    Button(
        onClick = { haptic.tap(); onClick() },
        shapes = ButtonDefaults.shapes(),
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = ButtonDefaults.MediumContainerHeight),
        contentPadding = ButtonDefaults.MediumContentPadding,
        colors = ButtonDefaults.buttonColors(
            containerColor = if (dark) scheme.primaryContainer else scheme.primary,
            contentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
        ),
    ) {
        Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(8.dp))
        Text(
            text = stringResource(R.string.calendars_add_action),
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

/** True when [CalendarsPage] has multiple account sub-sections (own account plus imported calendars). */
private fun CalendarTree.hasMultipleAccountTabs(): Boolean =
    externalCalendars.any { it.calendar.kind == ExternalCalendarKind.IMPORTED }

/**
 * Header of the calendar editor sheet: "Modifica eventi" over the long-press actions hint. When
 * multiple account sub-sections exist (and the bottom slot holds the account switch), shows the
 * circular "+" action in the header; with a single section, that action lives in the footer.
 */
@Composable
fun calendarsHeader(tree: CalendarTree?, onAdd: () -> Unit): SheetHeaderSpec = SheetHeaderSpec(
    title = stringResource(R.string.calendars_edit_title),
    subtitle = stringResource(R.string.calendars_long_press_hint),
    trailing = if (tree?.hasMultipleAccountTabs() == true) {
        {
            SheetHeaderActions {
                SheetIconAction(
                    icon = Icons.Outlined.Add,
                    label = stringResource(R.string.calendars_add_action),
                    onClick = onAdd,
                    enabled = true,
                    brand = true,
                    modifier = Modifier.testTag(CalendarsTestTags.ADD),
                )
            }
        }
    } else {
        null
    },
)

/** Header of the in-sheet chooser opened by the "+" button on [CalendarsPage]. */
@Composable
fun calendarsAddHeader(): SheetHeaderSpec = SheetHeaderSpec(
    title = stringResource(R.string.calendars_add_title),
    subtitle = stringResource(R.string.calendars_add_subtitle),
)

/**
 * In-sheet chooser opened from [CalendarsPage]'s "+" button ([SheetRoute.CalendarsAdd]): two tonal
 * option cards matching the app's in-sheet chooser language — following another degree programme
 * (added inside your own account) and importing someone else's shared account via QR code.
 */
@Composable
fun CalendarsAddPage(
    onFollowProgramme: () -> Unit,
    onImport: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = Modifier
            .fillSheetPage()
            .verticalScroll(rememberScrollState())
            .padding(start = 24.dp, end = 24.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        AddChooserOption(
            icon = Icons.Outlined.School,
            title = stringResource(R.string.calendars_follow_programme),
            subtitle = stringResource(R.string.follow_programme_subtitle),
            container = scheme.primaryContainer,
            onContainer = scheme.onPrimaryContainer,
            onClick = onFollowProgramme,
            modifier = Modifier.testTag(CalendarsTestTags.ADD_FOLLOW_PROGRAMME),
        )
        AddChooserOption(
            icon = Icons.Outlined.QrCodeScanner,
            title = stringResource(R.string.calendars_import),
            subtitle = stringResource(R.string.calendars_import_subtitle),
            container = scheme.secondaryContainer,
            onContainer = scheme.onSecondaryContainer,
            onClick = onImport,
            modifier = Modifier.testTag(CalendarsTestTags.ADD_IMPORT),
        )
    }
}

@Composable
private fun AddChooserOption(
    icon: ImageVector,
    title: String,
    subtitle: String,
    container: Color,
    onContainer: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    Surface(
        onClick = { haptic.tap(); onClick() },
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        color = container,
        contentColor = onContainer,
    ) {
        Row(
            modifier = Modifier.padding(18.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(48.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .background(onContainer.copy(alpha = 0.16f)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, contentDescription = null, modifier = Modifier.size(26.dp))
            }
            Spacer(Modifier.size(16.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(
                    subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Icon(
                Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                contentDescription = null,
                modifier = Modifier.size(24.dp),
            )
        }
    }
}

/**
 * Pill-shaped segmented switch at the foot of [CalendarsPage]: one segment per account, matching
 * the look and sliding thumb physics of `CareerSwitch`. Up to three accounts share the width
 * equally; from four the strip scrolls horizontally with a trailing fade. Long pressing any
 * account segment opens its actions menu (visibility toggle, share, edit/rename, export, remove).
 */
@Composable
private fun CalendarAccountSwitch(
    tabs: List<AccountTab>,
    pagerState: PagerState,
    actions: CalendarsActions,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (tabs.isEmpty()) return
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val selectedIndex = pagerState.targetPage.coerceIn(0, tabs.lastIndex)
    val shape = RoundedCornerShape(100.dp)

    BoxWithConstraints(
        modifier = modifier
            .fillMaxWidth()
            .testTag(CalendarsTestTags.ACCOUNT_SWITCH_BAR),
    ) {
        val scrolls = tabs.size > MAX_SHARED_SEGMENTS
        val innerWidth = maxWidth - 10.dp
        val segmentWidth = if (scrolls) ScrollingSegmentWidth else innerWidth / tabs.size
        val density = LocalDensity.current
        val segmentPx = with(density) { segmentWidth.toPx() }
        val scroll = rememberScrollState()
        if (scrolls) {
            LaunchedEffect(selectedIndex, segmentPx) {
                scroll.keepInView(selectedIndex, segmentPx, with(density) { innerWidth.toPx() })
            }
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(SwitchHeight)
                .clip(shape)
                .background(scheme.surfaceContainerHigh)
                .border(1.dp, scheme.outline.copy(alpha = 0.5f), shape)
                .padding(5.dp)
                .then(if (scrolls) Modifier.fadingEnd(scroll) else Modifier),
        ) {
            Box(
                modifier = Modifier
                    .then(if (scrolls) Modifier.horizontalScroll(scroll) else Modifier)
                    .fillMaxHeight(),
            ) {
                Box(
                    modifier = Modifier
                        .offset {
                            val maxPos = tabs.lastIndex.coerceAtLeast(0).toFloat()
                            val pos = (pagerState.currentPage + pagerState.currentPageOffsetFraction).coerceIn(0f, maxPos)
                            IntOffset((pos * segmentPx).roundToInt(), 0)
                        }
                        .width(segmentWidth)
                        .fillMaxHeight()
                        .clip(shape)
                        .background(scheme.primaryContainer),
                )
                Row(Modifier.fillMaxHeight().selectableGroup()) {
                    tabs.forEachIndexed { index, tab ->
                        val current = index == selectedIndex
                        AccountSegment(
                            tab = tab,
                            selected = current,
                            actions = actions,
                            onClick = {
                                if (!current) {
                                    haptic.tap()
                                    onSelect(index)
                                }
                            },
                            modifier = Modifier.width(segmentWidth),
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun AccountSegment(
    tab: AccountTab,
    selected: Boolean,
    actions: CalendarsActions,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    var menuExpanded by remember { mutableStateOf(false) }
    val menu = when (tab) {
        is AccountTab.Account -> listOf(
            MenuItem(
                icon = if (tab.visibility == CalendarGroupVisibility.ALL) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                label = stringResource(if (tab.visibility == CalendarGroupVisibility.ALL) R.string.calendars_hide_all else R.string.calendars_show_all),
                testTag = CalendarsTestTags.ACCOUNT_SWITCH,
            ) { actions.onToggleAccount() },
            MenuItem(
                icon = Icons.Outlined.Share,
                label = stringResource(R.string.calendars_share),
            ) { actions.onShare(tab.scope) },
            MenuItem(
                icon = Icons.Outlined.IosShare,
                label = stringResource(R.string.calendars_export),
                testTag = CalendarsTestTags.EXPORT,
            ) { actions.onExport(emptyList()) },
        )
        is AccountTab.Imported -> listOf(
            MenuItem(
                icon = if (tab.visibility == CalendarGroupVisibility.ALL) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                label = stringResource(if (tab.visibility == CalendarGroupVisibility.ALL) R.string.calendars_hide_all else R.string.calendars_show_all),
                testTag = CalendarsTestTags.groupSwitch(tab.scope),
            ) { actions.onToggleGroup(tab.node) },
            MenuItem(
                icon = Icons.Outlined.Share,
                label = stringResource(R.string.calendars_share),
            ) { actions.onShare(tab.scope) },
            MenuItem(
                icon = Icons.Outlined.DriveFileRenameOutline,
                label = stringResource(R.string.calendars_edit_details),
            ) { actions.onRename(tab.node.calendar.id) },
            MenuItem(
                icon = Icons.Outlined.IosShare,
                label = stringResource(R.string.calendars_export),
                testTag = CalendarsTestTags.EXPORT,
            ) { actions.onExport(tab.node.layers.map { it.id }) },
            MenuItem(
                icon = Icons.Outlined.Delete,
                label = stringResource(R.string.calendars_remove),
                destructive = true,
            ) { actions.onDelete(tab.node.calendar.id) },
        )
    }
    val color = when {
        selected -> scheme.onPrimaryContainer
        tab.active -> scheme.onSurface
        else -> scheme.onSurfaceVariant
    }
    Box(
        modifier = modifier
            .fillMaxHeight()
            .clip(RoundedCornerShape(100.dp))
            .combinedClickable(
                role = Role.Tab,
                onLongClickLabel = stringResource(R.string.calendars_group_menu, tab.title),
                onClick = onClick,
                onLongClick = { haptic.longPress(); menuExpanded = true },
            )
            .semantics {
                this.selected = selected
                contentDescription = tab.title
            }
            .testTag(CalendarsTestTags.accountTab(tab.scope)),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = tab.title,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = if (tab.active || selected) FontWeight.SemiBold else FontWeight.Medium,
            color = color,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 12.dp),
        )
        ActionsDropdown(
            expanded = menuExpanded,
            onDismissRequest = { menuExpanded = false },
            items = menu,
            modifier = Modifier.testTag(CalendarsTestTags.groupMenu(tab.scope)),
        )
    }
}

/** The student's own account page: careers, followed external programmes, and account-wide sources. */
@Composable
private fun AccountCard(
    account: AccountCalendarGroup,
    programmes: List<ExternalCalendarNode>,
    lessonCounts: Map<CareerId, Int>,
    actions: CalendarsActions,
) {
    GroupSurface(modifier = Modifier.testTag(CalendarsTestTags.ACCOUNT)) {
        Spacer(Modifier.size(8.dp))
        account.careers.forEach { career ->
            CareerSection(career = career, lessonCount = lessonCounts[career.career.id], actions = actions)
        }
        programmes.forEach { programme ->
            ProgrammeSection(node = programme, actions = actions)
        }
        val otherDeadlines = account.layers.filter { it.source != EventSource.DEADLINE || account.showsOtherDeadlines }
        if (otherDeadlines.isNotEmpty()) {
            Spacer(Modifier.size(4.dp))
            otherDeadlines.forEach { layer ->
                LayerRow(
                    layer = layer,
                    title = if (layer.source == EventSource.DEADLINE) stringResource(R.string.calendars_other_deadlines) else layer.displayName(),
                    subtitle = accountLayerSubtitle(layer.source),
                    actions = actions,
                    indent = 0,
                )
            }
        }
        Spacer(Modifier.size(8.dp))
    }
}

/** A career's collapsible section inside the account page: name and state, its sources when unfolded. */
@Composable
private fun CareerSection(career: CareerCalendarGroup, lessonCount: Int?, actions: CalendarsActions) {
    val stateLabel = stringResource(if (career.open) R.string.career_state_active else R.string.career_state_inactive)
    val shown = career.layers.count { it.visible }
    val summary = if (career.collapsed) {
        "$stateLabel · " + stringResource(R.string.calendars_visible_count, shown, career.layers.size)
    } else {
        stateLabel
    }
    GroupHeader(
        node = career,
        title = career.name,
        subtitle = summary,
        menu = listOf(
            MenuItem(
                icon = Icons.Outlined.EditCalendar,
                label = stringResource(R.string.manage_courses_title),
                testTag = CalendarsTestTags.MANAGE_COURSES,
            ) { actions.onManageCourses(career.career.id) },
            MenuItem(
                icon = Icons.Outlined.IosShare,
                label = stringResource(R.string.calendars_export),
                testTag = CalendarsTestTags.EXPORT,
            ) { actions.onExport(career.layers.map { it.id }) },
        ),
        actions = actions,
        dimmed = !career.open,
    )
    AnimatedVisibility(visible = !career.collapsed, enter = expandVertically(), exit = shrinkVertically()) {
        Column {
            career.layers.forEach { layer ->
                val layerMenu = buildList {
                    if (layer.source == EventSource.LESSON) {
                        add(
                            MenuItem(
                                icon = Icons.Outlined.EditCalendar,
                                label = stringResource(R.string.manage_courses_title),
                                testTag = CalendarsTestTags.MANAGE_COURSES,
                            ) { actions.onManageCourses(career.career.id) },
                        )
                    }
                    if (layer.source == EventSource.LESSON || layer.source == EventSource.EXAM) {
                        add(
                            MenuItem(
                                icon = Icons.Outlined.IosShare,
                                label = stringResource(R.string.calendars_export),
                                testTag = CalendarsTestTags.EXPORT,
                            ) { actions.onExport(listOf(layer.id)) },
                        )
                    }
                }
                LayerRow(
                    layer = layer,
                    title = layer.displayName(),
                    subtitle = when (layer.source) {
                        EventSource.LESSON -> lessonsSubtitle(lessonCount, layer)
                        EventSource.EXAM -> stringResource(R.string.calendars_exams_booked)
                        else -> stringResource(R.string.calendars_deadlines_career)
                    },
                    actions = actions,
                    indent = 1,
                    menu = layerMenu,
                )
            }
        }
    }
}

/** A followed external degree programme inside the student's own account page. */
@Composable
private fun ProgrammeSection(node: ExternalCalendarNode, actions: CalendarsActions) {
    val definition = node.calendar.definition
    val programme = node.calendar.programmeName ?: definition.programmeCode
    val stateLabel = stringResource(R.string.calendars_programme)
    val shown = node.layers.count { it.visible }
    val summary = if (node.collapsed) {
        "$stateLabel · " + stringResource(R.string.calendars_visible_count, shown, node.layers.size)
    } else {
        stateLabel
    }
    Column(modifier = Modifier.testTag(CalendarsTestTags.externalCalendar(node.calendar.id))) {
        GroupHeader(
            node = node,
            title = node.calendar.name,
            subtitle = summary,
            menu = listOf(
                MenuItem(Icons.Outlined.DriveFileRenameOutline, stringResource(R.string.calendars_rename)) { actions.onRename(node.calendar.id) },
                MenuItem(
                    icon = Icons.Outlined.IosShare,
                    label = stringResource(R.string.calendars_export),
                    testTag = CalendarsTestTags.EXPORT,
                ) { actions.onExport(node.layers.map { it.id }) },
                MenuItem(Icons.Outlined.Delete, stringResource(R.string.calendars_remove), destructive = true) { actions.onDelete(node.calendar.id) },
            ),
            actions = actions,
            dimmed = false,
        )
        AnimatedVisibility(visible = !node.collapsed, enter = expandVertically(), exit = shrinkVertically()) {
            Column {
                node.layers.forEach { layer ->
                    val count = definition.courses.size
                    val layerMenu = if (layer.source == EventSource.LESSON || layer.source == EventSource.EXAM) {
                        listOf(
                            MenuItem(
                                icon = Icons.Outlined.IosShare,
                                label = stringResource(R.string.calendars_export),
                                testTag = CalendarsTestTags.EXPORT,
                            ) { actions.onExport(listOf(layer.id)) },
                        )
                    } else {
                        emptyList()
                    }
                    LayerRow(
                        layer = layer,
                        title = if (layer.source == EventSource.EXAM) stringResource(R.string.calendars_exam_dates) else layer.displayName(),
                        subtitle = if (layer.source == EventSource.EXAM) {
                            stringResource(R.string.calendars_exam_dates_subtitle)
                        } else {
                            pluralStringResource(R.plurals.calendars_courses_count, count, count) + " · " + programme
                        },
                        actions = actions,
                        indent = 1,
                        menu = layerMenu,
                    )
                }
            }
        }
    }
}

/** An imported friend's calendar page: opens straight onto its sources (identity lives in the footer). */
@Composable
private fun ImportedAccountCard(node: ExternalCalendarNode, actions: CalendarsActions) {
    val definition = node.calendar.definition
    val programme = node.calendar.programmeName ?: definition.programmeCode
    GroupSurface(modifier = Modifier.testTag(CalendarsTestTags.externalCalendar(node.calendar.id))) {
        Spacer(Modifier.size(8.dp))
        node.layers.forEach { layer ->
            val count = definition.courses.size
            val layerMenu = if (layer.source == EventSource.LESSON || layer.source == EventSource.EXAM) {
                listOf(
                    MenuItem(
                        icon = Icons.Outlined.IosShare,
                        label = stringResource(R.string.calendars_export),
                        testTag = CalendarsTestTags.EXPORT,
                    ) { actions.onExport(listOf(layer.id)) },
                )
            } else {
                emptyList()
            }
            LayerRow(
                layer = layer,
                title = if (layer.source == EventSource.EXAM) stringResource(R.string.calendars_exam_dates) else layer.displayName(),
                subtitle = if (layer.source == EventSource.EXAM) {
                    stringResource(R.string.calendars_exam_dates_subtitle)
                } else {
                    pluralStringResource(R.plurals.calendars_courses_count, count, count) + " · " + programme
                },
                actions = actions,
                indent = 0,
                menu = layerMenu,
            )
        }
        Spacer(Modifier.size(8.dp))
    }
}

@Composable
private fun GroupSurface(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainer,
        contentColor = MaterialTheme.colorScheme.onSurface,
        shape = RoundedCornerShape(24.dp),
        modifier = modifier.fillMaxWidth(),
    ) {
        Column { content() }
    }
}

private class MenuItem(
    val icon: ImageVector,
    val label: String,
    val destructive: Boolean = false,
    val testTag: String? = null,
    val onClick: () -> Unit,
)

/**
 * A collapsible section heading inside [AccountCard]: the chevron folding it, its name over a
 * second line, and the switch of all its sources, which marks with a dash a section only partly
 * shown. Long pressing the row opens the section's actions menu.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun GroupHeader(
    node: CalendarGroupNode,
    title: String,
    subtitle: String,
    menu: List<MenuItem>,
    actions: CalendarsActions,
    dimmed: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val chevron by animateFloatAsState(if (node.collapsed) -90f else 0f, label = "group_chevron")
    val foldLabel = stringResource(if (node.collapsed) R.string.calendars_group_expand else R.string.calendars_group_collapse, title)
    var menuExpanded by remember { mutableStateOf(false) }
    Box {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .combinedClickable(
                    onClickLabel = foldLabel,
                    onLongClickLabel = stringResource(R.string.calendars_group_menu, title),
                    onClick = { haptic.tap(); actions.onSetCollapsed(node.scope, !node.collapsed) },
                    onLongClick = { haptic.longPress(); menuExpanded = true },
                )
                .padding(start = 12.dp, end = 12.dp, top = 6.dp, bottom = 6.dp)
                .testTag(CalendarsTestTags.groupHeader(node.scope)),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = Icons.Rounded.ExpandMore,
                contentDescription = null,
                tint = scheme.onSurfaceVariant,
                modifier = Modifier
                    .size(22.dp)
                    .rotate(chevron),
            )
            Spacer(Modifier.width(8.dp))
            Column(
                modifier = Modifier
                    .weight(1f)
                    .alpha(if (dimmed) 0.72f else 1f),
            ) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.semantics { heading() },
                )
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.width(8.dp))
            VisibilitySwitch(
                visibility = node.visibility,
                description = stringResource(R.string.calendars_group_visibility, title),
                onToggle = { actions.onToggleGroup(node) },
                modifier = Modifier.testTag(CalendarsTestTags.groupSwitch(node.scope)),
            )
        }
        ActionsDropdown(
            expanded = menuExpanded,
            onDismissRequest = { menuExpanded = false },
            items = menu,
            modifier = Modifier.testTag(CalendarsTestTags.groupMenu(node.scope)),
        )
    }
}

@Composable
private fun ActionsDropdown(
    expanded: Boolean,
    onDismissRequest: () -> Unit,
    items: List<MenuItem>,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    DropdownMenu(
        expanded = expanded,
        onDismissRequest = onDismissRequest,
        offset = DpOffset(x = 16.dp, y = 0.dp),
        modifier = modifier,
    ) {
        items.forEach { item ->
            val tint = if (item.destructive) scheme.error else scheme.onSurface
            DropdownMenuItem(
                text = { Text(item.label, color = tint) },
                onClick = { haptic.tap(); onDismissRequest(); item.onClick() },
                leadingIcon = {
                    Icon(
                        imageVector = item.icon,
                        contentDescription = null,
                        tint = if (item.destructive) scheme.error else scheme.onSurfaceVariant,
                    )
                },
                modifier = item.testTag?.let { Modifier.testTag(it) } ?: Modifier,
            )
        }
    }
}

/**
 * One source: its chip in its colour, its name over what it holds, and its switch. Tapping picks
 * its colour; when [menu] is non-empty, long pressing opens its actions (e.g. managing courses or
 * exporting).
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun LayerRow(
    layer: CalendarLayer,
    title: String,
    subtitle: String,
    actions: CalendarsActions,
    indent: Int,
    menu: List<MenuItem> = emptyList(),
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    var menuExpanded by remember { mutableStateOf(false) }
    val interactionModifier = if (menu.isEmpty()) {
        Modifier.clickable { haptic.tap(); actions.onOpenLayer(layer) }
    } else {
        Modifier.combinedClickable(
            onLongClickLabel = stringResource(R.string.calendars_group_menu, title),
            onClick = { haptic.tap(); actions.onOpenLayer(layer) },
            onLongClick = { haptic.longPress(); menuExpanded = true },
        )
    }
    Box {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .then(interactionModifier)
                .padding(start = 16.dp + 26.dp * indent, end = 12.dp, top = 8.dp, bottom = 8.dp)
                .testTag(CalendarsTestTags.calendar(layer.id)),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CalendarChip(layer = layer, size = 36.dp)
            Spacer(Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.width(8.dp))
            val description = title
            Switch(
                checked = layer.visible,
                onCheckedChange = { haptic.feather(); actions.onSetVisible(layer, it) },
                modifier = Modifier
                    .semantics { contentDescription = description }
                    .testTag(CalendarsTestTags.calendarSwitch(layer.id)),
            )
        }
        if (menu.isNotEmpty()) {
            ActionsDropdown(
                expanded = menuExpanded,
                onDismissRequest = { menuExpanded = false },
                items = menu,
            )
        }
    }
}

/** The switch of a whole calendar group: on unless all of it is hidden, with a dash when only part shows. */
@Composable
private fun VisibilitySwitch(
    visibility: CalendarGroupVisibility,
    description: String,
    onToggle: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    Switch(
        checked = visibility != CalendarGroupVisibility.NONE,
        onCheckedChange = { haptic.feather(); onToggle() },
        thumbContent = if (visibility == CalendarGroupVisibility.SOME) {
            { Icon(Icons.Rounded.Remove, contentDescription = null, modifier = Modifier.size(SwitchDefaults.IconSize)) }
        } else {
            null
        },
        modifier = modifier.semantics { contentDescription = description },
    )
}

@Composable
private fun lessonsSubtitle(count: Int?, layer: CalendarLayer): String {
    val colours = if (layer.colorKey == null) stringResource(R.string.calendars_course_colors) else null
    val courses = count?.let { pluralStringResource(R.plurals.calendars_courses_count, it, it) }
    return listOfNotNull(courses, colours).joinToString(" · ").ifEmpty { stringResource(R.string.calendars_course_colors) }
}

@Composable
private fun accountLayerSubtitle(source: EventSource): String = stringResource(
    when (source) {
        EventSource.APPOINTMENT -> R.string.calendars_appointments_account
        EventSource.LIBRARY -> R.string.calendars_library_account
        EventSource.MENSA -> R.string.calendars_mensa_account
        else -> R.string.calendars_other_deadlines_subtitle
    },
)

/** Scrolls the least needed to show the segment at [index] whole, with a segment's margin. */
private suspend fun ScrollState.keepInView(index: Int, segmentPx: Float, viewportPx: Float) {
    val start = index * segmentPx
    val end = start + segmentPx
    val target = when {
        start < value -> (start - segmentPx / 2).coerceAtLeast(0f)
        end > value + viewportPx -> end - viewportPx + segmentPx / 2
        else -> return
    }
    animateScrollTo(target.roundToInt().coerceIn(0, maxValue))
}

/** Fades the row out at the end edge while there is more to scroll to. */
private fun Modifier.fadingEnd(scroll: ScrollState): Modifier = this
    .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
    .drawWithContent {
        drawContent()
        if (scroll.value < scroll.maxValue) {
            val fade = 28.dp.toPx()
            drawRect(
                brush = Brush.horizontalGradient(
                    colors = listOf(Color.Black, Color.Transparent),
                    startX = size.width - fade,
                    endX = size.width,
                ),
                blendMode = BlendMode.DstIn,
            )
        }
    }

/** Keeps a horizontal scroll inside a page from turning into a swipe to the next account tab. */
private object KeepHorizontalScroll : NestedScrollConnection {
    override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset =
        Offset(available.x, 0f)

    override suspend fun onPostFling(consumed: Velocity, available: Velocity): Velocity =
        Velocity(available.x, 0f)
}

private const val MAX_SHARED_SEGMENTS = 3
private val ScrollingSegmentWidth = 132.dp
private val SwitchHeight = 56.dp
private val AccountSnap = tween<Float>(durationMillis = 350, easing = FastOutSlowInEasing)
