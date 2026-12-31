package it.attendance100.mybicocca.ui.screen.registry.subscreen.deadlines

import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.fillSheetState
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.exam.ExamGrade
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.screen.registry.state.DeadlineDetail
import it.attendance100.mybicocca.ui.screen.registry.state.DeadlineKind
import it.attendance100.mybicocca.ui.screen.registry.state.DeadlineSectionId
import it.attendance100.mybicocca.ui.screen.registry.state.DeadlineUrgency
import it.attendance100.mybicocca.ui.screen.registry.state.RegistryDeadline
import it.attendance100.mybicocca.ui.screen.registry.state.groupDeadlineSections
import it.attendance100.mybicocca.ui.theme.accentText
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

private val MonthFormat: DateTimeFormatter
    @Composable
    @ReadOnlyComposable
    get() = DateTimeFormatter.ofPattern("MMM", currentLocale())

private val NextFormat: DateTimeFormatter
    @Composable
    @ReadOnlyComposable
    get() = DateTimeFormatter.ofPattern("d MMM", currentLocale())

/**
 * The scadenzario sheet's pinned header: the "Scadenzario" / "Deadlines" title over the
 * count summary for the next 30 days, the count accented in the primary colour. The summary
 * appears once the spine has loaded.
 */
@Composable
fun deadlinesHeader(deadlines: List<RegistryDeadline>, loading: Boolean): SheetHeaderSpec {
    val primary = MaterialTheme.colorScheme.accentText()
    return SheetHeaderSpec(
        title = stringResource(R.string.deadlines_title),
        subtitle = if (loading) null else buildAnnotatedString {
            if (deadlines.isEmpty()) {
                append(stringResource(R.string.deadlines_none_next_30))
            } else {
                withStyle(SpanStyle(color = primary, fontWeight = FontWeight.Bold)) {
                    append(pluralStringResource(R.plurals.deadlines_count, deadlines.size, deadlines.size))
                }
                append(stringResource(R.string.deadlines_next_30_suffix))
            }
        },
    )
}

/**
 * Scadenzario: the registry deadline spine rendered as a vertical timeline on a sheet page,
 * opened from the Scadenze banner. When more than one kind of deadline is present, a compact
 * multi-select Material 3 [FilterChip] bar sits directly under the sheet header. Entries are
 * grouped into Monday–Sunday time-window sections (`Overdue`, `This week`, `Next week`,
 * `Later`), collapsing the date column and switching to a compact continuation dot for
 * subsequent entries on the same day. Tapping an entry dismisses the sheet and routes to the
 * owning sub-screen so its sheet replaces this one cleanly.
 *
 * The spine merges several live feature streams (outcomes, taxes, bookings, calls), so the
 * sheet waits for ALL of them behind one loading state instead of showing a partial list:
 * loading holds a minimum-duration indicator so quick fetches don't flash it (already
 * loaded data renders instantly), a failure that arrives before the spine materializes
 * surfaces an error page with retry — instead of a loading state that can never complete —
 * and a settled empty spine shows the empty copy.
 */
@Composable
fun DeadlinesPage(
    deadlines: List<RegistryDeadline>,
    loading: Boolean,
    failure: Throwable?,
    onRetry: () -> Unit,
) {
    val dismissControl = LocalSheetDismissControl.current
    val scheme = MaterialTheme.colorScheme
    val today = remember { LocalDate.now(AppClock.clock) }

    val showLoading = rememberMinDurationLoading(loading = loading)
    val settled = !loading && !showLoading

    var selectedKinds by remember { mutableStateOf(emptySet<DeadlineKind>()) }
    val countsByKind = remember(deadlines) {
        DeadlineKind.entries.mapNotNull { kind ->
            val count = deadlines.count { it.kind == kind }
            if (count > 0) kind to count else null
        }
    }
    val activeFilters = remember(selectedKinds, countsByKind) {
        val available = countsByKind.mapTo(HashSet()) { it.first }
        selectedKinds.intersect(available)
    }
    val visibleDeadlines = remember(deadlines, activeFilters) {
        if (activeFilters.isEmpty()) deadlines else deadlines.filter { it.kind in activeFilters }
    }
    val sections = remember(visibleDeadlines, today) {
        groupDeadlineSections(visibleDeadlines, today)
    }

    Column(
        modifier = Modifier.fillSheetPage(),
    ) {
        when {
            failure != null && loading -> SheetError(
                cause = failure,
                onRetry = onRetry,
                modifier = Modifier.fillSheetState(),
            )

            !settled -> SheetLoadingIndicator(
                label = stringResource(R.string.deadlines_loading),
                modifier = Modifier.fillSheetState(),
            )

            deadlines.isEmpty() -> Box(
                modifier = Modifier
                    .fillSheetState()
                    .padding(bottom = 24.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = stringResource(R.string.deadlines_none_imminent),
                    fontSize = 14.sp,
                    color = scheme.onSurfaceVariant,
                )
            }

            else -> {
                if (countsByKind.size > 1) {
                    DeadlineFilterBar(
                        countsByKind = countsByKind,
                        selectedKinds = activeFilters,
                        onToggleKind = { kind ->
                            selectedKinds = if (kind in activeFilters) {
                                activeFilters - kind
                            } else {
                                activeFilters + kind
                            }
                        },
                    )
                }

                Column(
                    modifier = Modifier
                        .sheetBodyWeight(this)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .padding(start = 20.dp, top = 6.dp, end = 20.dp, bottom = 24.dp),
                ) {
                    sections.forEachIndexed { sectionIndex, section ->
                        Text(
                            text = stringResource(section.id.labelRes()).uppercase(),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Bold,
                            letterSpacing = 0.8.sp,
                            color = if (section.id == DeadlineSectionId.OVERDUE) {
                                scheme.error
                            } else {
                                scheme.onSurfaceVariant
                            },
                            modifier = Modifier
                                .padding(
                                    top = if (sectionIndex == 0) 4.dp else 18.dp,
                                    bottom = 6.dp,
                                )
                                .semantics { heading() },
                        )

                        section.items.forEachIndexed { itemIndex, deadline ->
                            val sameDayAsPrevious =
                                itemIndex > 0 && section.items[itemIndex - 1].date == deadline.date
                            TimelineEvent(
                                deadline = deadline,
                                today = today,
                                isFirst = itemIndex == 0,
                                isLast = itemIndex == section.items.lastIndex,
                                sameDayAsPrevious = sameDayAsPrevious,
                                onClick = {
                                    dismissControl?.dismiss()
                                    deadline.onClick()
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DeadlineFilterBar(
    countsByKind: List<Pair<DeadlineKind, Int>>,
    selectedKinds: Set<DeadlineKind>,
    onToggleKind: (DeadlineKind) -> Unit,
) {
    val haptic = rememberHapticManager()
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(start = 20.dp, top = 2.dp, end = 20.dp, bottom = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        countsByKind.forEach { (kind, count) ->
            val selected = kind in selectedKinds
            FilterChip(
                selected = selected,
                onClick = {
                    haptic.tap()
                    onToggleKind(kind)
                },
                label = {
                    Text(
                        text = "${stringResource(kind.filterLabelRes())} $count",
                        maxLines = 1,
                    )
                },
                leadingIcon = if (selected) {
                    {
                        Icon(
                            imageVector = Icons.Rounded.Check,
                            contentDescription = null,
                            modifier = Modifier.size(FilterChipDefaults.IconSize),
                        )
                    }
                } else {
                    null
                },
                shape = RoundedCornerShape(12.dp),
            )
        }
    }
}

@Composable
private fun SheetError(
    cause: Throwable,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    SheetMessage(
        icon = Icons.Outlined.CloudOff,
        title = stringResource(R.string.deadlines_load_failed),
        body = stringResource(cause.friendlyMessage()),
        modifier = modifier,
        action = { RetryButton(onClick = onRetry) },
    )
}

/**
 * One timeline entry: the date column (omitted for subsequent entries on the same date),
 * the node rail — full ringed node on the first entry of a date, compact 10.dp solid
 * continuation dot on subsequent entries of the same date, both centered at 26.dp — and
 * the tappable card. Urgency maps cleanly to the active theme: [DeadlineUrgency.Overdue]
 * uses `error`, [DeadlineUrgency.Urgent] uses `primary`, and [DeadlineUrgency.Upcoming]
 * uses `onSurfaceVariant`.
 */
@Composable
private fun TimelineEvent(
    deadline: RegistryDeadline,
    today: LocalDate,
    isFirst: Boolean,
    isLast: Boolean,
    sameDayAsPrevious: Boolean,
    onClick: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val accent = when (deadline.urgency) {
        DeadlineUrgency.Overdue -> scheme.error
        DeadlineUrgency.Urgent -> scheme.accentText()
        DeadlineUrgency.Upcoming -> scheme.onSurfaceVariant
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min),
    ) {
        if (sameDayAsPrevious) {
            Spacer(modifier = Modifier.width(46.dp))
        } else {
            Column(
                modifier = Modifier
                    .width(46.dp)
                    .padding(top = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    text = "%02d".format(deadline.date.dayOfMonth),
                    fontSize = 29.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = (-1).sp,
                    color = scheme.onSurface,
                )
                Text(
                    text = deadline.date.format(MonthFormat).uppercase(),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 0.8.sp,
                    color = scheme.onSurfaceVariant,
                )
            }
        }

        Box(
            modifier = Modifier
                .width(24.dp)
                .fillMaxHeight(),
            contentAlignment = Alignment.TopCenter,
        ) {
            if (!isFirst || !isLast) {
                val railModifier = when {
                    isFirst -> Modifier
                        .padding(top = 26.dp)
                        .fillMaxHeight()
                    isLast -> Modifier.height(26.dp)
                    else -> Modifier.fillMaxHeight()
                }
                Box(
                    modifier = Modifier
                        .width(3.dp)
                        .then(railModifier)
                        .background(scheme.outlineVariant),
                )
            }

            if (sameDayAsPrevious) {
                Box(
                    modifier = Modifier
                        .padding(top = 21.dp)
                        .size(10.dp)
                        .clip(CircleShape)
                        .background(accent),
                )
            } else {
                Box(
                    modifier = Modifier
                        .padding(top = 14.dp)
                        .size(24.dp)
                        .clip(CircleShape)
                        .background(accent.copy(alpha = 0.16f)),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        modifier = Modifier
                            .size(18.dp)
                            .clip(CircleShape)
                            .background(accent),
                        contentAlignment = Alignment.Center,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(10.dp)
                                .clip(CircleShape)
                                .background(scheme.surface),
                        )
                    }
                }
            }
        }

        val kickerText = listOfNotNull(
            stringResource(deadline.kind.kickerRes()),
            deadline.tag,
            relativeLabel(
                today = today,
                date = deadline.date,
                byDeadline = deadline.byDeadline,
                expired = deadline.expired,
            ),
        ).joinToString(" · ").uppercase()

        val titleText = deadline.title ?: stringResource(deadline.kind.fallbackTitleRes())
        val detailText = deadline.detail?.let { formatDetail(it) }

        Surface(
            onClick = { haptic.tap(); onClick() },
            modifier = Modifier
                .weight(1f)
                .padding(start = 6.dp, top = 6.dp, bottom = if (isLast) 4.dp else 14.dp),
            shape = RoundedCornerShape(18.dp),
            color = scheme.surfaceContainerHigh,
            contentColor = scheme.onSurface,
        ) {
            Row(
                modifier = Modifier.padding(start = 15.dp, top = 13.dp, end = 12.dp, bottom = 13.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = kickerText,
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.ExtraBold,
                        letterSpacing = 0.8.sp,
                        color = accent,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = titleText,
                        fontSize = 15.5.sp,
                        fontWeight = FontWeight.ExtraBold,
                        letterSpacing = (-0.3).sp,
                        color = scheme.onSurface,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    detailText?.let {
                        Text(
                            text = it,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = scheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 4.dp),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                Spacer(Modifier.width(10.dp))
                Icon(
                    imageVector = Icons.Rounded.ChevronRight,
                    contentDescription = null,
                    tint = scheme.onSurfaceVariant.copy(alpha = 0.45f),
                    modifier = Modifier.size(20.dp),
                )
            }
        }
    }
}

@StringRes
private fun DeadlineKind.kickerRes(): Int = when (this) {
    DeadlineKind.RESULT -> R.string.deadlines_kind_result
    DeadlineKind.TAX -> R.string.deadlines_kind_tax
    DeadlineKind.EXAM -> R.string.deadlines_kind_exam
    DeadlineKind.BOOKING -> R.string.deadlines_kind_booking
}

@StringRes
private fun DeadlineKind.filterLabelRes(): Int = when (this) {
    DeadlineKind.RESULT -> R.string.deadlines_filter_result
    DeadlineKind.TAX -> R.string.deadlines_filter_tax
    DeadlineKind.EXAM -> R.string.deadlines_filter_exam
    DeadlineKind.BOOKING -> R.string.deadlines_filter_booking
}

@StringRes
private fun DeadlineKind.fallbackTitleRes(): Int = when (this) {
    DeadlineKind.RESULT -> R.string.deadlines_fallback_result
    DeadlineKind.TAX -> R.string.deadlines_fallback_tax
    DeadlineKind.EXAM -> R.string.deadlines_fallback_exam
    DeadlineKind.BOOKING -> R.string.deadlines_fallback_booking
}

@StringRes
private fun DeadlineSectionId.labelRes(): Int = when (this) {
    DeadlineSectionId.OVERDUE -> R.string.deadlines_section_overdue
    DeadlineSectionId.THIS_WEEK -> R.string.deadlines_section_this_week
    DeadlineSectionId.NEXT_WEEK -> R.string.deadlines_section_next_week
    DeadlineSectionId.LATER -> R.string.deadlines_section_later
}

@Composable
private fun formatDetail(detail: DeadlineDetail): String? = when (detail) {
    is DeadlineDetail.ExamResultDecision -> when (val grade = detail.grade) {
        is ExamGrade.Numeric -> {
            val gradeLabel = if (grade.value >= 31) "30L" else grade.value.toString()
            stringResource(R.string.deadlines_detail_grade_decide, gradeLabel)
        }
        ExamGrade.Passed -> stringResource(R.string.deadlines_detail_passed_decide)
        else -> stringResource(R.string.deadlines_detail_decide)
    }

    is DeadlineDetail.TaxPayment -> stringResource(
        R.string.deadlines_detail_tax_pagopa,
        formatAmount(detail.amount, currentLocale()),
    )

    is DeadlineDetail.BookedExamShift -> listOfNotNull(
        detail.time?.let { time ->
            stringResource(
                R.string.deadlines_detail_exam_time,
                "%02d:%02d".format(time.hour, time.minute),
            )
        },
        detail.room,
    ).joinToString(" · ").ifBlank { null }

    DeadlineDetail.BookingClosing -> stringResource(R.string.deadlines_detail_booking_closes)
}

/**
 * Relative wording for the card kicker: cutoff dates read "Entro N giorni" / "Due in N days",
 * plain events read "Tra N giorni" / "In N days", and expired or past items read "Scaduta" /
 * "Overdue".
 */
@Composable
private fun relativeLabel(
    today: LocalDate,
    date: LocalDate,
    byDeadline: Boolean,
    expired: Boolean,
): String {
    val days = ChronoUnit.DAYS.between(today, date)
    if (expired || days < 0L) return stringResource(R.string.deadlines_relative_overdue)
    return if (byDeadline) {
        when (days) {
            0L -> stringResource(R.string.deadlines_relative_due_today)
            1L -> stringResource(R.string.deadlines_relative_due_tomorrow)
            else -> pluralStringResource(
                R.plurals.deadlines_relative_due_in_days,
                days.toInt(),
                days.toInt(),
            )
        }
    } else {
        when (days) {
            0L -> stringResource(R.string.deadlines_relative_today)
            1L -> stringResource(R.string.deadlines_relative_tomorrow)
            else -> pluralStringResource(
                R.plurals.deadlines_relative_in_days,
                days.toInt(),
                days.toInt(),
            )
        }
    }
}

private fun formatAmount(amount: Double, locale: Locale): String =
    "€ " + String.format(locale, "%,.2f", amount)

/** Formats the soonest deadline for the banner summary ("prossima il 2 giu"). */
@Composable
@ReadOnlyComposable
fun nextDeadlineLabel(date: LocalDate): String = date.format(NextFormat)
