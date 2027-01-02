package it.attendance100.mybicocca.ui.screen.registry.subscreen.library.component

import android.content.res.Configuration
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateIntAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Timelapse
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.ToggleButtonDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.library.LibraryBookingConstraints
import it.attendance100.mybicocca.domain.model.library.LibrarySeat
import it.attendance100.mybicocca.domain.model.library.LibraryZone
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryPreview
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryPreviewDefaults
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.ext.durationLabel
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import it.attendance100.mybicocca.ui.theme.accentText
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import java.time.format.DateTimeFormatter

private val MonthTitleFormat: DateTimeFormatter
    @Composable
    @ReadOnlyComposable
    get() = DateTimeFormatter.ofPattern("LLLL yyyy", currentLocale())
private val TimeFormat = DateTimeFormatter.ofPattern("HH:mm")
private val WeekdayLetters = listOf("L", "M", "M", "G", "V", "S", "D")
private val CardShape = RoundedCornerShape(28.dp)

/**
 * Wizard step 2: compact zone header over the month calendar, duration selector and live start
 * times, with a pinned "Scegli il posto" footer that enables once a start time is chosen.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalLayoutApi::class)
@Composable
internal fun DateTimePage(
    zone: LibraryZone?,
    libraryName: String,
    constraints: Loadable<LibraryBookingConstraints>,
    constraintsStatus: SyncStatus,
    selectedDate: LocalDate?,
    selectedDuration: Int?,
    seats: Loadable<List<LibrarySeat>>,
    seatsStatus: SyncStatus,
    availableStartTimes: List<LocalTime>,
    selectedStartTime: LocalTime?,
    enabled: Boolean,
    onSelectDate: (LocalDate) -> Unit,
    onSelectDuration: (Int) -> Unit,
    onSelectStartTime: (LocalTime) -> Unit,
    onContinue: () -> Unit,
    onRetryConstraints: () -> Unit,
    onRetrySeats: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val haptic = rememberHapticManager()

    Column(
        modifier = modifier.fillSheetPage(),
    ) {
        Column(
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth()
                .padding(horizontal = 24.dp)
                .sheetScrollClip(aboveFooter = true)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            if (zone != null) {
                ZoneHeader(zone = zone, libraryName = libraryName)
            }

            when (constraints) {
                Loadable.NotYetLoaded -> when (constraintsStatus) {
                    is SyncStatus.Failed -> SheetMessage(
                        icon = Icons.Outlined.CalendarMonth,
                        title = stringResource(R.string.common_error_title),
                        body = stringResource(R.string.library_availability_loading_failed),
                        action = { RetryButton(onClick = onRetryConstraints) },
                    )

                    else -> LibraryLoading(label = stringResource(R.string.library_availability_loading))
                }

                is Loadable.Loaded -> {
                    val openDays = constraints.value.openDays
                    Card(
                        icon = Icons.Outlined.CalendarMonth,
                        title = stringResource(R.string.library_day),
                    ) {
                        if (openDays.isEmpty()) {
                            Message(stringResource(R.string.library_no_bookable_days))
                        } else {
                            CalendarSection(
                                openDays = openDays,
                                selectedDate = selectedDate,
                                enabled = enabled,
                                onSelectDate = {
                                    haptic.tap()
                                    onSelectDate(it)
                                },
                            )
                        }
                    }

                    if (constraints.value.durationsMinutes.isNotEmpty()) {
                        Card(
                            icon = Icons.Outlined.Timelapse,
                            title = stringResource(R.string.library_duration),
                        ) {
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                constraints.value.durationsMinutes.forEach { minutes ->
                                    ToggleButton(
                                        checked = minutes == selectedDuration,
                                        onCheckedChange = {
                                            haptic.tap()
                                            onSelectDuration(minutes)
                                        },
                                        enabled = enabled,
                                        shapes = ToggleButtonDefaults.shapes(),
                                    ) {
                                        Text(durationLabel(minutes), fontWeight = FontWeight.SemiBold)
                                    }
                                }
                            }
                        }
                    }

                    if (selectedDate != null && selectedDuration != null) {
                        Card(
                            icon = Icons.Outlined.Schedule,
                            title = stringResource(R.string.library_start_time),
                        ) {
                            StartTimeSection(
                                seats = seats,
                                seatsStatus = seatsStatus,
                                availableStartTimes = availableStartTimes,
                                selectedStartTime = selectedStartTime,
                                enabled = enabled,
                                onSelectStartTime = {
                                    haptic.tap()
                                    onSelectStartTime(it)
                                },
                                onRetry = onRetrySeats,
                            )
                        }
                    }
                    Spacer(Modifier.size(4.dp))
                }
            }
        }

        Button(
            onClick = { haptic.tap(); onContinue() },
            enabled = enabled && selectedStartTime != null,
            shapes = ButtonDefaults.shapes(),
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = ButtonDefaults.MediumContainerHeight)
                .padding(start = 24.dp, end = 24.dp, top = 8.dp, bottom = 24.dp),
            contentPadding = ButtonDefaults.MediumContentPadding,
            colors = ButtonDefaults.buttonColors(
                containerColor = if (dark) scheme.primaryContainer else scheme.primary,
                contentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
            ),
        ) {
            Text(
                stringResource(R.string.library_choose_seat),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun StartTimeSection(
    seats: Loadable<List<LibrarySeat>>,
    seatsStatus: SyncStatus,
    availableStartTimes: List<LocalTime>,
    selectedStartTime: LocalTime?,
    enabled: Boolean,
    onSelectStartTime: (LocalTime) -> Unit,
    onRetry: () -> Unit,
) {
    when (seats) {
        Loadable.NotYetLoaded -> when (seatsStatus) {
            is SyncStatus.Failed -> Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(
                    stringResource(R.string.library_times_loading_failed),
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.weight(1f),
                )
                RetryButton(onClick = onRetry)
            }

            else -> LibraryLoading(label = stringResource(R.string.library_times_loading))
        }

        is Loadable.Loaded -> {
            if (availableStartTimes.isEmpty()) {
                Message(stringResource(R.string.library_no_available_times))
            } else {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    availableStartTimes.forEach { time ->
                        ToggleButton(
                            checked = time == selectedStartTime,
                            onCheckedChange = { onSelectStartTime(time) },
                            enabled = enabled,
                            shapes = ToggleButtonDefaults.shapes(),
                        ) {
                            Text(time.format(TimeFormat), fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Card(
    icon: ImageVector,
    title: String,
    content: @Composable () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(shape = CardShape, color = scheme.surfaceContainerLow, modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(icon, contentDescription = null, tint = scheme.primary, modifier = Modifier.size(20.dp))
                Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, color = scheme.onSurface)
            }
            content()
        }
    }
}

@Composable
private fun Message(text: String) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CalendarSection(
    openDays: List<LocalDate>,
    selectedDate: LocalDate?,
    enabled: Boolean,
    onSelectDate: (LocalDate) -> Unit,
) {
    val minMonth = remember(openDays) { YearMonth.from(openDays.min()) }
    val maxMonth = remember(openDays) { YearMonth.from(openDays.max()) }
    var month by remember(openDays) {
        mutableStateOf(selectedDate?.let { YearMonth.from(it) } ?: minMonth)
    }
    val availableSet = remember(openDays) { openDays.toHashSet() }
    val haptic = rememberHapticManager()

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                text = month.format(MonthTitleFormat)
                    .replaceFirstChar { it.titlecase(currentLocale()) },
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.weight(1f),
            )
            FilledTonalIconButton(
                onClick = { haptic.tap(); if (month > minMonth) month = month.minusMonths(1) },
                enabled = enabled && month > minMonth,
                modifier = Modifier.size(40.dp),
                shapes = IconButtonDefaults.shapes(),
                colors = monthNavColors(),
            ) {
                Icon(
                    Icons.AutoMirrored.Rounded.KeyboardArrowLeft,
                    contentDescription = stringResource(R.string.library_previous_month),
                )
            }
            Spacer(Modifier.size(6.dp))
            FilledTonalIconButton(
                onClick = { haptic.tap(); if (month < maxMonth) month = month.plusMonths(1) },
                enabled = enabled && month < maxMonth,
                modifier = Modifier.size(40.dp),
                shapes = IconButtonDefaults.shapes(),
                colors = monthNavColors(),
            ) {
                Icon(
                    Icons.AutoMirrored.Rounded.KeyboardArrowRight,
                    contentDescription = stringResource(R.string.library_next_month),
                )
            }
        }

        Row(modifier = Modifier.fillMaxWidth()) {
            WeekdayLetters.forEach {
                Text(
                    text = it,
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.weight(1f),
                )
            }
        }
        monthWeeks(month).forEach { week ->
            Row(modifier = Modifier.fillMaxWidth()) {
                week.forEach { day ->
                    if (day == null) {
                        Spacer(Modifier.weight(1f))
                    } else {
                        DayCell(
                            date = day,
                            available = day in availableSet,
                            selected = day == selectedDate,
                            isToday = day == LocalDate.now(AppClock.clock),
                            enabled = enabled,
                            onSelectDate = onSelectDate,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun monthNavColors() = IconButtonDefaults.filledTonalIconButtonColors(
    containerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
    contentColor = MaterialTheme.colorScheme.primary,
)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun DayCell(
    date: LocalDate,
    available: Boolean,
    selected: Boolean,
    isToday: Boolean,
    enabled: Boolean,
    onSelectDate: (LocalDate) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val haptic = rememberHapticManager()
    val cornerPercent by animateIntAsState(
        targetValue = if (selected) 32 else 50,
        animationSpec = motion.defaultSpatialSpec(),
        label = "day_corner",
    )
    val container by animateColorAsState(
        targetValue = when {
            selected -> scheme.primary
            available -> scheme.surfaceContainerHighest
            else -> Color.Transparent
        },
        animationSpec = motion.defaultEffectsSpec(),
        label = "day_color",
    )
    val content = when {
        selected -> scheme.onPrimary
        !available -> scheme.onSurfaceVariant.copy(alpha = 0.45f)
        isToday -> scheme.accentText()
        else -> scheme.onSurface
    }

    Box(
        modifier = modifier
            .aspectRatio(1f)
            .padding(3.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (available) {
            Surface(
                onClick = { haptic.tap(); onSelectDate(date) },
                enabled = enabled,
                shape = RoundedCornerShape(cornerPercent),
                color = container,
                border = if (isToday && !selected) BorderStroke(1.5.dp, scheme.primary) else null,
                modifier = Modifier.fillMaxSize(),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Text(
                        text = date.dayOfMonth.toString(),
                        style = MaterialTheme.typography.bodyLarge,
                        fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                        color = content,
                    )
                }
            }
        } else {
            Text(
                text = date.dayOfMonth.toString(),
                style = MaterialTheme.typography.bodyLarge,
                color = content,
            )
        }
    }
}

private fun monthWeeks(month: YearMonth): List<List<LocalDate?>> {
    val length = month.lengthOfMonth()
    val leadingBlanks = month.atDay(1).dayOfWeek.value - 1
    val cells = ArrayList<LocalDate?>(leadingBlanks + length)
    repeat(leadingBlanks) { cells.add(null) }
    for (day in 1..length) cells.add(month.atDay(day))
    while (cells.size % 7 != 0) cells.add(null)
    return cells.chunked(7)
}

@Preview(name = "DateTime Loaded · Light", showBackground = true)
@Composable
private fun DateTimeLoadedLightPreview() {
    LibraryPreview(dark = false) {
        DateTimePage(
            zone = LibraryPreviewDefaults.Zones.first(),
            libraryName = LibraryPreviewDefaults.Libraries.first().name,
            constraints = Loadable.Loaded(LibraryPreviewDefaults.Constraints),
            constraintsStatus = SyncStatus.Idle,
            selectedDate = LibraryPreviewDefaults.Today,
            selectedDuration = 120,
            seats = Loadable.Loaded(LibraryPreviewDefaults.Seats),
            seatsStatus = SyncStatus.Idle,
            availableStartTimes = LibraryPreviewDefaults.Constraints.openHours,
            selectedStartTime = LocalTime.of(14, 0),
            enabled = true,
            onSelectDate = {},
            onSelectDuration = {},
            onSelectStartTime = {},
            onContinue = {},
            onRetryConstraints = {},
            onRetrySeats = {},
        )
    }
}

@Preview(
    name = "DateTime Loaded · Dark",
    showBackground = true,
    uiMode = Configuration.UI_MODE_NIGHT_YES,
    backgroundColor = PreviewBgDark,
)
@Composable
private fun DateTimeLoadedDarkPreview() {
    LibraryPreview(dark = true) {
        DateTimePage(
            zone = LibraryPreviewDefaults.Zones.first(),
            libraryName = LibraryPreviewDefaults.Libraries.first().name,
            constraints = Loadable.Loaded(LibraryPreviewDefaults.Constraints),
            constraintsStatus = SyncStatus.Idle,
            selectedDate = LibraryPreviewDefaults.Today,
            selectedDuration = 120,
            seats = Loadable.Loaded(LibraryPreviewDefaults.Seats),
            seatsStatus = SyncStatus.Idle,
            availableStartTimes = LibraryPreviewDefaults.Constraints.openHours,
            selectedStartTime = LocalTime.of(14, 0),
            enabled = true,
            onSelectDate = {},
            onSelectDuration = {},
            onSelectStartTime = {},
            onContinue = {},
            onRetryConstraints = {},
            onRetrySeats = {},
        )
    }
}

@Preview(name = "DateTime Loading · Light", showBackground = true)
@Composable
private fun DateTimeLoadingLightPreview() {
    LibraryPreview(dark = false) {
        DateTimePage(
            zone = LibraryPreviewDefaults.Zones[1],
            libraryName = LibraryPreviewDefaults.Libraries.first().name,
            constraints = Loadable.NotYetLoaded,
            constraintsStatus = SyncStatus.Refreshing,
            selectedDate = null,
            selectedDuration = null,
            seats = Loadable.NotYetLoaded,
            seatsStatus = SyncStatus.Idle,
            availableStartTimes = emptyList(),
            selectedStartTime = null,
            enabled = true,
            onSelectDate = {},
            onSelectDuration = {},
            onSelectStartTime = {},
            onContinue = {},
            onRetryConstraints = {},
            onRetrySeats = {},
        )
    }
}
