package it.attendance100.mybicocca.ui.screen.registry.subscreen.deadlines

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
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
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.screen.registry.state.DeadlineUrgency
import it.attendance100.mybicocca.ui.screen.registry.state.RegistryDeadline
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

private val MonthFormat: DateTimeFormatter
    @Composable
    @ReadOnlyComposable
    get() = DateTimeFormatter.ofPattern("MMM", currentLocale())

private val NextFormat: DateTimeFormatter
    @Composable
    @ReadOnlyComposable
    get() = DateTimeFormatter.ofPattern("d MMM", currentLocale())

/**
 * The scadenzario sheet's pinned header: the "Scadenzario" title over the count summary for
 * the next 30 days, the count accented in the primary colour. The summary appears once the
 * spine has loaded.
 */
@Composable
fun deadlinesHeader(deadlines: List<RegistryDeadline>, loading: Boolean): SheetHeaderSpec {
    val primary = MaterialTheme.colorScheme.primary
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
 * opened from the Scadenze banner. Each entry pairs a big date column with a ringed node on a
 * continuous connector rail and a tappable card (accented kicker + relative label, title,
 * optional detail); tapping dismisses the sheet, then routes to the owning sub-screen, so its
 * sheet replaces this one rather than stacking above it. The title and count summary live in
 * the sheet's pinned header ([deadlinesHeader]).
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

    Column(
        modifier = Modifier.fillMaxSize(),
    ) {
        when {
            failure != null && loading -> SheetError(
                cause = failure,
                onRetry = onRetry,
                modifier = Modifier.fillMaxSize(),
            )

            !settled -> SheetLoadingIndicator(
                label = stringResource(R.string.deadlines_loading),
                modifier = Modifier.fillMaxSize(),
            )

            deadlines.isEmpty() -> Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(bottom = 24.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = stringResource(R.string.deadlines_none_imminent),
                    fontSize = 14.sp,
                    color = scheme.onSurfaceVariant,
                )
            }

            else -> Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(start = 20.dp, top = 6.dp, end = 20.dp, bottom = 24.dp),
            ) {
                deadlines.forEachIndexed { index, deadline ->
                    TimelineEvent(
                        deadline = deadline,
                        today = today,
                        isLast = index == deadlines.lastIndex,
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
 * One timeline entry: the date column, the node rail — a continuous connector carrying a
 * ringed node (soft outer glow, accent ring, surface centre) at the card's top, stopping at
 * the node rather than trailing off for the last event — and the tappable card. The node
 * and kicker accent follows the active palette — the primary accent for urgent items, a
 * muted neutral for the rest — so urgent deadlines pop in whichever theme is selected.
 */
@Composable
private fun TimelineEvent(
    deadline: RegistryDeadline,
    today: LocalDate,
    isLast: Boolean,
    onClick: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val accent =
        if (deadline.urgency == DeadlineUrgency.Urgent) scheme.primary else scheme.onSurfaceVariant

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min),
    ) {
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

        Box(
            modifier = Modifier
                .width(24.dp)
                .fillMaxHeight(),
            contentAlignment = Alignment.TopCenter,
        ) {
            Box(
                modifier = Modifier
                    .width(3.dp)
                    .then(if (isLast) Modifier.height(26.dp) else Modifier.fillMaxHeight())
                    .background(scheme.outlineVariant),
            )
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

        Surface(
            onClick = { haptic.tap(); onClick() },
            modifier = Modifier
                .weight(1f)
                .padding(start = 6.dp, top = 6.dp, bottom = 14.dp),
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
                        text = listOfNotNull(deadline.kicker, deadline.tag, relativeLabel(today, deadline.date, deadline.byDeadline))
                            .joinToString(" · ")
                            .uppercase(),
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.ExtraBold,
                        letterSpacing = 0.8.sp,
                        color = accent,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = deadline.title,
                        fontSize = 15.5.sp,
                        fontWeight = FontWeight.ExtraBold,
                        letterSpacing = (-0.3).sp,
                        color = scheme.onSurface,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    deadline.detail?.let {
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

/**
 * Relative wording for the card kicker: cutoff dates read "Entro N giorni", plain events
 * read "Tra N giorni", and both degrade to "Scaduta" once past.
 */
private fun relativeLabel(today: LocalDate, date: LocalDate, byDeadline: Boolean): String {
    val days = ChronoUnit.DAYS.between(today, date)
    return if (byDeadline) {
        when {
            days < 0L -> "Scaduta"
            days == 0L -> "Entro oggi"
            days == 1L -> "Entro 1 giorno"
            else -> "Entro $days giorni"
        }
    } else {
        when {
            days < 0L -> "Scaduta"
            days == 0L -> "Oggi"
            days == 1L -> "Domani"
            else -> "Tra $days giorni"
        }
    }
}

/** Formats the soonest deadline for the banner summary ("prossima il 2 giu"). */
@Composable
@ReadOnlyComposable
fun nextDeadlineLabel(date: LocalDate): String = date.format(NextFormat)
