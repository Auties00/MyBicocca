package it.attendance100.mybicocca.ui.screen.calendar.subscreen.calendars

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Badge
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material.icons.outlined.IosShare
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.calendar.CalendarColorKey
import it.attendance100.mybicocca.domain.model.calendar.CalendarEvent
import it.attendance100.mybicocca.domain.model.calendar.CalendarGroupVisibility
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.calendar.CalendarLayer
import it.attendance100.mybicocca.domain.model.calendar.CalendarScope
import it.attendance100.mybicocca.domain.model.calendar.CalendarTree
import it.attendance100.mybicocca.domain.model.calendar.CareerCalendarGroup
import it.attendance100.mybicocca.domain.model.calendar.EventSource
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendar
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarDefinition
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarKind
import it.attendance100.mybicocca.domain.model.calendar.ExternalCalendarNode
import it.attendance100.mybicocca.domain.model.calendar.SystemCalendar
import it.attendance100.mybicocca.ui.component.button.SheetHeaderActions
import it.attendance100.mybicocca.ui.component.button.SheetIconAction
import it.attendance100.mybicocca.ui.component.directory.segmentedShape
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.screen.calendar.component.EventCard
import it.attendance100.mybicocca.ui.screen.calendar.component.EventCardDensity
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import java.time.format.DateTimeFormatter
import java.util.Locale
import androidx.compose.material.icons.outlined.Person
import it.attendance100.mybicocca.ui.screen.calendar.theme.LocalEventPalette
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material.icons.outlined.Palette
import androidx.compose.material.icons.outlined.Visibility

/**
 * One calendar of the "Calendari" sheet, as the student sees it: a career (its lessons, exams and
 * deadlines together), a programme or shared calendar they added, or one of the account's own
 * sources (appointments, library, canteen, other deadlines).
 */
sealed interface CalendarUnit {
    /** The [SheetRoute.CalendarDetail] key naming it. */
    val key: String
    val layers: List<CalendarLayer>

    data class Career(val group: CareerCalendarGroup) : CalendarUnit {
        override val key: String get() = group.scope.key
        override val layers: List<CalendarLayer> get() = group.layers
    }

    data class External(val node: ExternalCalendarNode) : CalendarUnit {
        override val key: String get() = node.scope.key
        override val layers: List<CalendarLayer> get() = node.layers
    }

    data class AccountLayer(val layer: CalendarLayer) : CalendarUnit {
        override val key: String get() = LAYER_PREFIX + layer.id.value
        override val layers: List<CalendarLayer> get() = listOf(layer)
    }

    val visibility: CalendarGroupVisibility
        get() {
            val shown = layers.count { it.visible }
            return when {
                layers.isEmpty() || shown == layers.size -> CalendarGroupVisibility.ALL
                shown == 0 -> CalendarGroupVisibility.NONE
                else -> CalendarGroupVisibility.SOME
            }
        }

    companion object {
        const val LAYER_PREFIX = "layer:"
    }
}

/** The ids the export of this calendar starts from: all of its sources the export can write. */
fun CalendarUnit.exportIds(): List<String> = layers.map { it.id.value }

/** The calendar [key] names in this tree, or null once it is gone (an added calendar removed). */
fun CalendarTree.unit(key: String): CalendarUnit? {
    if (key.startsWith(CalendarUnit.LAYER_PREFIX)) {
        return get(CalendarId(key.removePrefix(CalendarUnit.LAYER_PREFIX)))?.let(CalendarUnit::AccountLayer)
    }
    val scope = CalendarScope.parse(key) ?: return null
    account.careers.firstOrNull { it.scope == scope }?.let { return CalendarUnit.Career(it) }
    return externalCalendars.firstOrNull { it.scope == scope }?.let(CalendarUnit::External)
}

/** The calendar's name as its row and page title show it. */
@Composable
fun CalendarUnit.title(): String = when (this) {
    is CalendarUnit.Career -> group.name
    is CalendarUnit.External -> node.calendar.name
    is CalendarUnit.AccountLayer ->
        if (layer.source == EventSource.DEADLINE) stringResource(R.string.calendars_other_deadlines) else layer.displayName()
}

/** What kind of calendar it is: "Carriera · Attiva", "Corso di studi seguito" and the like. */
@Composable
fun CalendarUnit.kindLabel(): String = when (this) {
    is CalendarUnit.Career -> stringResource(
        R.string.calendar_kind_career,
        stringResource(if (group.open) R.string.career_state_active else R.string.career_state_inactive),
    )
    is CalendarUnit.External -> when (node.calendar.kind) {
        ExternalCalendarKind.PROGRAMME -> stringResource(R.string.calendar_kind_programme)
        ExternalCalendarKind.IMPORTED -> node.calendar.label?.let { stringResource(R.string.calendar_kind_imported_from, it) }
            ?: stringResource(R.string.calendar_kind_imported)
    }
    is CalendarUnit.AccountLayer -> stringResource(R.string.calendar_kind_account)
}

/** The layer standing for the whole calendar in its chip and its page's tint: lessons for a career. */
val CalendarUnit.leadLayer: CalendarLayer? get() = layers.firstOrNull()

/** Header of a calendar's page: its name over its kind, with Edit while it only shows and Close while it is edited. */
@Composable
fun calendarDetailHeader(unit: CalendarUnit?, editing: Boolean, onEdit: () -> Unit, onCancel: () -> Unit): SheetHeaderSpec =
    SheetHeaderSpec(
        title = unit?.title() ?: stringResource(R.string.calendars_title),
        subtitle = unit?.kindLabel(),
        trailing = unit?.let {
            {
                SheetHeaderActions {
                    if (editing) {
                        SheetIconAction(
                            icon = Icons.Outlined.Close,
                            label = stringResource(R.string.calendar_detail_cancel),
                            onClick = onCancel,
                            modifier = Modifier.testTag(CalendarsTestTags.DETAIL_CANCEL),
                        )
                    } else {
                        SheetIconAction(
                            icon = Icons.Outlined.Edit,
                            label = stringResource(R.string.calendar_detail_edit),
                            onClick = onEdit,
                            modifier = Modifier.testTag(CalendarsTestTags.DETAIL_EDIT),
                        )
                    }
                }
            }
        },
    )

/** The edits of a calendar's page in edit mode, applied together by Save. */
data class CalendarEditDraft(
    val key: String,
    val name: String,
    val label: String,
    val colors: Map<CalendarId, CalendarColorKey?>,
)

class CalendarDetailActions(
    val onToggle: () -> Unit,
    val onSetVisible: (CalendarLayer, Boolean) -> Unit,
    val onOpenEvent: (CalendarEvent) -> Unit,
    val onExport: () -> Unit,
    val onManageCourses: () -> Unit,
    val onShareWithFriends: () -> Unit,
    val onRemove: () -> Unit,
    val onDraftChange: ((CalendarEditDraft) -> CalendarEditDraft) -> Unit,
    val onSave: () -> Unit,
)

/**
 * A calendar's page ([SheetRoute.CalendarDetail]), full screen: its sources and courses, what it
 * is with its colour, switch, sharing and export, then its next events. With [draft] set the
 * page turns into its editor in place: name and label for an added calendar, each source's colour,
 * the courses of a career, removal, and Save at the foot.
 */
@Composable
fun CalendarDetailPage(
    unit: CalendarUnit,
    upcoming: List<CalendarEvent>?,
    courseCount: Int?,
    draft: CalendarEditDraft?,
    actions: CalendarDetailActions,
) {
    Column(modifier = Modifier.fillMaxSize().testTag(CalendarsTestTags.DETAIL)) {
        AnimatedContent(
            targetState = draft != null,
            transitionSpec = { fadeIn() togetherWith fadeOut() },
            label = "calendarDetailMode",
            modifier = Modifier.weight(1f),
        ) { editing ->
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                if (editing && draft != null) {
                    EditContent(unit, draft, actions)
                } else {
                    ViewContent(unit, upcoming, courseCount, actions)
                }
            }
        }
        if (draft != null) SaveFooter(draft = draft, onSave = actions.onSave)
    }
}

@Composable
private fun ColumnScope.ViewContent(unit: CalendarUnit, upcoming: List<CalendarEvent>?, courseCount: Int?, actions: CalendarDetailActions) {
    if (unit !is CalendarUnit.AccountLayer) {
        Section(stringResource(R.string.calendar_detail_sources)) {
            unit.layers.forEachIndexed { index, layer ->
                SourceRow(
                    layer = layer,
                    title = layer.sourceTitle(unit),
                    first = index == 0,
                    last = index == unit.layers.lastIndex,
                    onChange = { actions.onSetVisible(layer, it) },
                )
            }
        }
    }
    val courses = (unit as? CalendarUnit.External)?.node?.calendar?.definition?.courses.orEmpty()
    if (courses.isNotEmpty()) {
        Section(pluralStringResource(R.plurals.calendars_courses_count, courses.size, courses.size)) {
            courses.forEachIndexed { index, course ->
                InfoRow(
                    icon = Icons.Outlined.School,
                    label = null,
                    value = course.name,
                    first = index == 0,
                    last = index == courses.lastIndex,
                )
            }
        }
    }
    Section(stringResource(R.string.calendar_detail_info)) {
        val rows = infoRows(unit, courseCount)
        rows.forEachIndexed { index, row ->
            InfoRow(row.icon, row.label, row.value, first = index == 0, last = false)
        }
        ColorRow(unit)
        ShowRow(unit, onToggle = actions.onToggle)
        if (unit is CalendarUnit.Career || unit.isImported) {
            InfoRow(
                icon = Icons.Outlined.Share,
                label = null,
                value = stringResource(R.string.calendar_detail_share_friends),
                first = false,
                last = false,
                onClick = actions.onShareWithFriends,
            )
        }
        InfoRow(
            icon = Icons.Outlined.Download,
            label = null,
            value = stringResource(R.string.calendar_detail_export),
            first = false,
            last = true,
            onClick = actions.onExport,
            modifier = Modifier.testTag(CalendarsTestTags.DETAIL_SHARE),
        )
    }
    Section(stringResource(R.string.calendar_detail_upcoming)) {
        when {
            upcoming == null -> Unit
            upcoming.isEmpty() -> Text(
                text = stringResource(R.string.calendar_detail_upcoming_empty),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 8.dp),
            )
            else -> UpcomingList(upcoming, actions.onOpenEvent)
        }
    }
}

/** The calendar's colours: one line per source, its dot beside what its colour is called. */
@Composable
private fun ColorRow(unit: CalendarUnit) {
    val scheme = MaterialTheme.colorScheme
    Surface(color = scheme.surfaceContainer, shape = segmentedShape(false, false), modifier = Modifier.fillMaxWidth()) {
        Row(modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Surface(shape = RoundedCornerShape(14.dp), color = scheme.surfaceContainerHigh, modifier = Modifier.size(40.dp)) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(Icons.Outlined.Palette, contentDescription = null, tint = scheme.onSurfaceVariant, modifier = Modifier.size(22.dp))
                }
            }
            Spacer(Modifier.width(14.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(stringResource(R.string.calendar_detail_color), style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold, color = scheme.onSurfaceVariant)
                unit.layers.forEach { layer ->
                    val key = layer.colorKey
                    val name = when {
                        key != null -> stringResource(key.labelRes())
                        SystemCalendar.of(layer.source).hashesCourses -> stringResource(R.string.calendars_course_colors)
                        else -> stringResource(R.string.calendars_color_default)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        CalendarDot(layer = layer, size = 12.dp)
                        Spacer(Modifier.width(10.dp))
                        Text(
                            text = if (unit.layers.size > 1) "${layer.sourceTitle(unit)} · $name" else name,
                            style = MaterialTheme.typography.bodyLarge,
                        )
                    }
                }
            }
        }
    }
}

/** The calendar's switch, dashed when only some of its sources show. */
@Composable
private fun ShowRow(unit: CalendarUnit, onToggle: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val title = stringResource(R.string.calendar_detail_show)
    Surface(color = scheme.surfaceContainer, shape = segmentedShape(false, false), modifier = Modifier.fillMaxWidth()) {
        Row(modifier = Modifier.padding(start = 14.dp, end = 12.dp, top = 10.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Surface(shape = RoundedCornerShape(14.dp), color = scheme.surfaceContainerHigh, modifier = Modifier.size(40.dp)) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(Icons.Outlined.Visibility, contentDescription = null, tint = scheme.onSurfaceVariant, modifier = Modifier.size(22.dp))
                }
            }
            Spacer(Modifier.width(14.dp))
            Text(title, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
            VisibilitySwitch(
                visibility = unit.visibility,
                description = title,
                onToggle = onToggle,
                modifier = Modifier.testTag(CalendarsTestTags.DETAIL_SWITCH),
            )
        }
    }
}

private val CalendarUnit.isImported: Boolean
    get() = this is CalendarUnit.External && node.calendar.kind == ExternalCalendarKind.IMPORTED

private class InfoRowData(val icon: ImageVector, val label: String?, val value: String, val onClick: (() -> Unit)? = null)

@Composable
private fun infoRows(unit: CalendarUnit, courseCount: Int?): List<InfoRowData> = buildList {
    add(InfoRowData(Icons.Outlined.Badge, stringResource(R.string.calendar_detail_kind), unit.kindLabel()))
    when (unit) {
        is CalendarUnit.Career -> courseCount?.let {
            add(InfoRowData(Icons.Outlined.School, stringResource(R.string.calendar_detail_courses), pluralStringResource(R.plurals.calendars_courses_count, it, it)))
        }
        is CalendarUnit.External -> {
            val calendar = unit.node.calendar
            calendar.label?.let { add(InfoRowData(Icons.Outlined.Person, stringResource(R.string.calendar_detail_label), it)) }
            val programme = listOfNotNull(calendar.programmeName, calendar.definition.programmeCode).distinct().joinToString(" · ")
            if (programme.isNotBlank()) add(InfoRowData(Icons.Outlined.School, stringResource(R.string.calendar_detail_programme), programme))
            val year = calendar.definition.academicYear
            add(InfoRowData(Icons.Outlined.CalendarMonth, stringResource(R.string.calendar_detail_year), "$year/${(year + 1) % 100}"))
        }
        is CalendarUnit.AccountLayer -> Unit
    }
}

@Composable
private fun ColumnScope.EditContent(unit: CalendarUnit, draft: CalendarEditDraft, actions: CalendarDetailActions) {
    if (unit is CalendarUnit.External) {
        Section(stringResource(R.string.calendar_detail_details)) {
            OutlinedTextField(
                value = draft.name,
                onValueChange = { text -> actions.onDraftChange { it.copy(name = text.take(ExternalCalendarDefinition.NAME_MAX)) } },
                label = { Text(stringResource(R.string.calendars_editor_name)) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag(CalendarsTestTags.NAME_FIELD),
            )
            if (unit.isImported) {
                OutlinedTextField(
                    value = draft.label,
                    onValueChange = { text -> actions.onDraftChange { it.copy(label = text.take(ExternalCalendar.LABEL_MAX)) } },
                    label = { Text(stringResource(R.string.calendars_editor_label)) },
                    placeholder = { Text(stringResource(R.string.calendars_editor_label_placeholder)) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 8.dp)
                        .testTag(CalendarsTestTags.LABEL_FIELD),
                )
            }
        }
    }
    val palette = LocalEventPalette.current
    unit.layers.filter { SystemCalendar.of(it.source).recolorable }.forEach { layer ->
        Section(
            if (unit is CalendarUnit.AccountLayer) stringResource(R.string.calendars_editor_color)
            else stringResource(R.string.calendar_detail_color_of, layer.sourceTitle(unit)),
        ) {
            ColorSwatchPicker(
                selected = draft.colors[layer.id],
                defaultLabel = stringResource(
                    if (SystemCalendar.of(layer.source).hashesCourses) R.string.calendars_course_colors else R.string.calendars_color_default,
                ),
                defaultSwatch = palette.defaultSwatchOf(layer.source),
                onSelect = { key -> actions.onDraftChange { it.copy(colors = it.colors + (layer.id to key)) } },
                modifier = Modifier.padding(horizontal = 8.dp),
            )
        }
    }
    if (unit is CalendarUnit.Career || unit is CalendarUnit.External) {
        Section(stringResource(R.string.calendar_detail_more)) {
            if (unit is CalendarUnit.Career) {
                InfoRow(
                    icon = Icons.Outlined.EditCalendar,
                    label = null,
                    value = stringResource(R.string.manage_courses_title),
                    first = true,
                    last = true,
                    onClick = actions.onManageCourses,
                    modifier = Modifier.testTag(CalendarsTestTags.MANAGE_COURSES),
                )
            } else {
                InfoRow(
                    icon = Icons.Outlined.Delete,
                    label = null,
                    value = stringResource(R.string.calendars_remove),
                    first = true,
                    last = true,
                    destructive = true,
                    onClick = actions.onRemove,
                )
            }
        }
    }
}

@Composable
private fun CalendarLayer.sourceTitle(unit: CalendarUnit): String =
    if (unit is CalendarUnit.External && source == EventSource.EXAM) stringResource(R.string.calendars_exam_dates) else displayName()

@Composable
private fun Section(title: String, content: @Composable ColumnScope.() -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.primary,
            modifier = Modifier.padding(start = 8.dp, bottom = 8.dp),
        )
        content()
    }
}

private val DayFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("EEE d MMM", Locale.getDefault())

@Composable
private fun UpcomingList(events: List<CalendarEvent>, onOpen: (CalendarEvent) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        events.forEach { event ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = event.date.format(DayFormat).replaceFirstChar { it.titlecase() },
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.width(72.dp).padding(start = 8.dp),
                )
                EventCard(
                    event = event,
                    onClick = { onOpen(event) },
                    forcedDensity = EventCardDensity.Full,
                    modifier = Modifier
                        .weight(1f)
                        .height(64.dp),
                )
            }
        }
    }
}

@Composable
private fun SourceRow(layer: CalendarLayer, title: String, first: Boolean, last: Boolean, onChange: (Boolean) -> Unit) {
    val haptic = rememberHapticManager()
    Surface(color = MaterialTheme.colorScheme.surfaceContainer, shape = segmentedShape(first, last), modifier = Modifier.fillMaxWidth()) {
        Row(modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            CalendarChip(layer = layer, size = 40.dp)
            Spacer(Modifier.width(14.dp))
            Text(title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
            Switch(
                checked = layer.visible,
                onCheckedChange = { haptic.feather(); onChange(it) },
                modifier = Modifier
                    .semantics { contentDescription = title }
                    .testTag(CalendarsTestTags.calendarSwitch(layer.id)),
            )
        }
    }
}

@Composable
private fun InfoRow(
    icon: ImageVector,
    label: String?,
    value: String,
    first: Boolean,
    last: Boolean,
    modifier: Modifier = Modifier,
    destructive: Boolean = false,
    onClick: (() -> Unit)? = null,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val content: @Composable () -> Unit = {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .padding(0.dp),
                contentAlignment = Alignment.Center,
            ) {
                Surface(shape = RoundedCornerShape(14.dp), color = scheme.surfaceContainerHigh, modifier = Modifier.size(40.dp)) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(icon, contentDescription = null, tint = if (destructive) scheme.error else scheme.onSurfaceVariant, modifier = Modifier.size(22.dp))
                    }
                }
            }
            Spacer(Modifier.width(14.dp))
            Column(modifier = Modifier.weight(1f)) {
                if (label != null) {
                    Text(label, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold, color = scheme.onSurfaceVariant)
                }
                Text(
                    text = value,
                    style = MaterialTheme.typography.bodyLarge,
                    color = if (destructive) scheme.error else scheme.onSurface,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (onClick != null && !destructive) {
                Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = scheme.onSurfaceVariant)
            }
        }
    }
    if (onClick != null) {
        Surface(
            onClick = { haptic.tap(); onClick() },
            color = scheme.surfaceContainer,
            shape = segmentedShape(first, last),
            modifier = modifier.fillMaxWidth(),
            content = content,
        )
    } else {
        Surface(color = scheme.surfaceContainer, shape = segmentedShape(first, last), modifier = modifier.fillMaxWidth(), content = content)
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun SaveFooter(draft: CalendarEditDraft, onSave: () -> Unit) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    Button(
        onClick = { haptic.tap(); onSave() },
        enabled = draft.name.length <= ExternalCalendarDefinition.NAME_MAX,
        shapes = ButtonDefaults.shapes(),
        colors = ButtonDefaults.buttonColors(
            containerColor = if (dark) scheme.primaryContainer else scheme.primary,
            contentColor = if (dark) scheme.onPrimaryContainer else Color.White,
        ),
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp)
            .height(56.dp)
            .testTag(CalendarsTestTags.SAVE),
    ) {
        Text(stringResource(R.string.calendars_save), fontWeight = FontWeight.SemiBold)
    }
}
