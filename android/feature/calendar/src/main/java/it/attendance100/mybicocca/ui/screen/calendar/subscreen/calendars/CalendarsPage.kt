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
import it.attendance100.mybicocca.ui.component.directory.segmentedShape
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.Upload
import androidx.compose.material3.IconButton

/** What the tiles of the calendars sheet do. */
class CalendarsActions(
    val onOpen: (CalendarUnit) -> Unit,
    val onToggle: (CalendarUnit) -> Unit,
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
 * inside the student's own account right alongside their careers. Each calendar is one tile, a
 * career with its lessons, exams and deadlines together; tapping a calendar opens its page ([CalendarDetailPage]), where it is edited and shared. Following another programme or importing a shared calendar opens from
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
 * Header of the calendars sheet: "Visualizza calendari" over what it is for, then the plain "+"
 * when the account switch holds the foot (with a single account the "+" is the footer button), and
 * a menu exporting calendars or importing a shared one from its link.
 */
@Composable
fun calendarsHeader(tree: CalendarTree?, onAdd: () -> Unit, onExport: () -> Unit, onImport: () -> Unit): SheetHeaderSpec = SheetHeaderSpec(
    title = stringResource(R.string.calendars_edit_title),
    subtitle = stringResource(R.string.calendars_subtitle),
    trailing = {
        val haptic = rememberHapticManager()
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(end = 4.dp)) {
            if (tree?.hasMultipleAccountTabs() == true) {
                IconButton(
                    onClick = { haptic.tap(); onAdd() },
                    modifier = Modifier.testTag(CalendarsTestTags.ADD),
                ) {
                    Icon(Icons.Outlined.Add, contentDescription = stringResource(R.string.calendars_add_action))
                }
            }
            var menu by remember { mutableStateOf(false) }
            Box {
                IconButton(
                    onClick = { haptic.tap(); menu = true },
                    modifier = Modifier.testTag(CalendarsTestTags.MENU),
                ) {
                    Icon(Icons.Outlined.MoreVert, contentDescription = stringResource(R.string.calendars_menu))
                }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    DropdownMenuItem(
                        text = { Text(stringResource(R.string.calendars_export)) },
                        leadingIcon = { Icon(Icons.Outlined.Download, contentDescription = null) },
                        onClick = { haptic.tap(); menu = false; onExport() },
                        modifier = Modifier.testTag(CalendarsTestTags.EXPORT),
                    )
                    DropdownMenuItem(
                        text = { Text(stringResource(R.string.calendars_menu_import)) },
                        leadingIcon = { Icon(Icons.Outlined.Upload, contentDescription = null) },
                        onClick = { haptic.tap(); menu = false; onImport() },
                        modifier = Modifier.testTag(CalendarsTestTags.IMPORT),
                    )
                }
            }
        }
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
 * equally; from four the strip scrolls horizontally with a trailing fade.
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
    val color = when {
        selected -> scheme.onPrimaryContainer
        tab.active -> scheme.onSurface
        else -> scheme.onSurfaceVariant
    }
    Box(
        modifier = modifier
            .fillMaxHeight()
            .clip(RoundedCornerShape(100.dp))
            .clickable(role = Role.Tab, onClick = onClick)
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
    }
}

/** The student's own account page: a tile per career, per followed programme, and per account-wide source. */
@Composable
private fun AccountCard(
    account: AccountCalendarGroup,
    programmes: List<ExternalCalendarNode>,
    lessonCounts: Map<CareerId, Int>,
    actions: CalendarsActions,
) {
    val units = buildList {
        account.careers.forEach { add(CalendarUnit.Career(it)) }
        programmes.forEach { add(CalendarUnit.External(it)) }
        account.layers
            .filter { it.source != EventSource.DEADLINE || account.showsOtherDeadlines }
            .forEach { add(CalendarUnit.AccountLayer(it)) }
    }
    Column(
        modifier = Modifier.testTag(CalendarsTestTags.ACCOUNT),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        units.forEachIndexed { index, unit ->
            CalendarTile(
                unit = unit,
                subtitle = tileSubtitle(unit, lessonCounts),
                first = index == 0,
                last = index == units.lastIndex,
                actions = actions,
            )
        }
    }
}

/** An imported friend's calendar page: the one tile of that calendar (its name lives in the footer). */
@Composable
private fun ImportedAccountCard(node: ExternalCalendarNode, actions: CalendarsActions) {
    val unit = CalendarUnit.External(node)
    CalendarTile(unit = unit, subtitle = tileSubtitle(unit, emptyMap()), first = true, last = true, actions = actions)
}

@Composable
private fun tileSubtitle(unit: CalendarUnit, lessonCounts: Map<CareerId, Int>): String = when (unit) {
    is CalendarUnit.Career -> {
        val count = lessonCounts[unit.group.career.id]
        listOfNotNull(
            unit.kindLabel(),
            count?.let { pluralStringResource(R.plurals.calendars_courses_count, it, it) },
        ).joinToString(" · ")
    }
    is CalendarUnit.External -> {
        val count = unit.node.calendar.definition.courses.size
        unit.kindLabel() + " · " + pluralStringResource(R.plurals.calendars_courses_count, count, count)
    }
    is CalendarUnit.AccountLayer -> accountLayerSubtitle(unit.layer.source)
}

/**
 * One calendar: its chip in its colour, its name over what it is, and its switch. Tapping it opens
 * its page ([CalendarDetailPage]); the switch shows or hides all of it, dashed when only part shows.
 */
@Composable
private fun CalendarTile(
    unit: CalendarUnit,
    subtitle: String,
    first: Boolean,
    last: Boolean,
    actions: CalendarsActions,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val title = unit.title()
    val dimmed = unit is CalendarUnit.Career && !unit.group.open
    Surface(
        onClick = { haptic.tap(); actions.onOpen(unit) },
        color = scheme.surfaceContainer,
        contentColor = scheme.onSurface,
        shape = segmentedShape(first, last),
        modifier = Modifier
            .fillMaxWidth()
            .testTag(CalendarsTestTags.tile(unit.key)),
    ) {
        Row(
            modifier = Modifier.padding(start = 14.dp, end = 12.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            unit.leadLayer?.let { CalendarChip(layer = it, size = 40.dp) }
            Spacer(Modifier.width(14.dp))
            Column(
                modifier = Modifier
                    .weight(1f)
                    .alpha(if (dimmed) 0.72f else 1f),
            ) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.SemiBold,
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
            VisibilitySwitch(
                visibility = unit.visibility,
                description = stringResource(R.string.calendars_group_visibility, title),
                onToggle = { actions.onToggle(unit) },
                modifier = Modifier.testTag(CalendarsTestTags.tileSwitch(unit.key)),
            )
        }
    }
}

/** The switch of a whole calendar group: on unless all of it is hidden, with a dash when only part shows. */
@Composable
internal fun VisibilitySwitch(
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
