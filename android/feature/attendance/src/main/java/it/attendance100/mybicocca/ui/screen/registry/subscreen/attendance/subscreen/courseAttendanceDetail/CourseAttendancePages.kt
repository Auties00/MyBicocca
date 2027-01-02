package it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.subscreen.courseAttendanceDetail

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.EventBusy
import androidx.compose.material3.CircularWavyProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.utils.capitalizeString
import it.attendance100.mybicocca.domain.model.attendance.ClassroomAttendance
import it.attendance100.mybicocca.domain.model.attendance.CourseAttendance
import it.attendance100.mybicocca.domain.model.attendance.SessionAttendance
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.component.input.SegmentedSwitch
import it.attendance100.mybicocca.ui.screen.registry.theme.RegistryAccent
import it.attendance100.mybicocca.ui.screen.registry.theme.registryAccent
import it.attendance100.mybicocca.ui.theme.accentMark
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/**
 * The course page inside the Presenze sheet: a swipable pager with one attendance tab per
 * source — "Lezioni" from the EasyStaff badge telemetry, plus one per Moodle session register
 * — driven by the same sliding segmented footer the esami sostenuti modal uses. The hosting
 * sheet's pinned header carries the course name; each tab is a single hero ring with at most
 * one supporting stat row beneath it.
 *
 * The pager body has a fixed height sized to the tab layout (every tab body is equally tall),
 * so the sheet never resizes while swiping between sources. Page snapping uses a decelerating
 * tween: a stiff critically-damped spring reads as a hard snap, while the expressive spatial
 * spec is underdamped and overshoots, wobbling at the edge. Overscroll is disabled on the
 * pager, since leftover fling velocity at the page bound would trigger the stretch effect and
 * read as the content deforming at the end of every swipe. The segmented footer is always
 * present, even with the single "Lezioni" tab — it is part of the page's identity, not just a
 * switcher.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun CourseOverviewPage(course: CourseAttendance) {
    val tabs = remember(course) { course.attendanceTabs() }
    val pagerState = rememberPagerState { tabs.size }
    val scope = rememberCoroutineScope()
    val haptic = rememberHapticManager()

    val flingBehavior = PagerDefaults.flingBehavior(
        state = pagerState,
        snapAnimationSpec = tween(durationMillis = 350, easing = FastOutSlowInEasing),
    )

    Column(modifier = Modifier.fillSheetPage()) {
        HorizontalPager(
            state = pagerState,
            flingBehavior = flingBehavior,
            overscrollEffect = null,
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth()
                .padding(start = 24.dp, end = 24.dp, bottom = 16.dp),
            verticalAlignment = Alignment.Top,
        ) { pageIndex ->
            when (val tab = tabs[pageIndex]) {
                is AttendanceTab.Lezioni -> LezioniTabBody(classroom = tab.classroom)
                is AttendanceTab.Register -> RegisterTabBody(session = tab.session)
            }
        }

        SegmentedSwitch(
            options = tabs.indices.toList(),
            selected = pagerState.targetPage.coerceIn(0, tabs.lastIndex),
            onSelected = { index ->
                haptic.tap(); scope.launch {
                pagerState.animateScrollToPage(
                    index
                )
            }
            },
            label = { tabs[it].title() },
            modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 10.dp, bottom = 24.dp),
        )
    }
}

private sealed interface AttendanceTab {
    val title: @Composable () -> String

    /** EasyStaff in-classroom badge telemetry. */
    data class Lezioni(val classroom: ClassroomAttendance?) : AttendanceTab {
        override val title: @Composable () -> String get() = { stringResource(R.string.registry_tab_lezioni) }
    }

    /** One Moodle mod_attendance session register. */
    data class Register(val session: SessionAttendance) : AttendanceTab {
        override val title: @Composable () -> String get() = { session.tabTitle() }
    }
}

private fun CourseAttendance.attendanceTabs(): List<AttendanceTab> = buildList {
    add(AttendanceTab.Lezioni(classroomAttendance))
    sessionAttendance.forEach { add(AttendanceTab.Register(it)) }
}

/** Moodle register names arrive as "Presenze LABORATORIO": the prefix is dropped and what remains is sentence-cased. */
@Composable
private fun SessionAttendance.tabTitle(): String {
    val cleaned = label.trim()
        .let { if (it.startsWith("presenze", ignoreCase = true)) it.drop("presenze".length) else it }
        .trim()
        .lowercase()
        .capitalizeString()
    return cleaned.ifBlank { stringResource(R.string.registry_tab_sessioni) }
}

/**
 * EasyStaff tab: the hero presence ring — green once the minimum frequenza for the exam is
 * met, yellow while still below it — with the minimum itself footnoted inside.
 */
@Composable
private fun LezioniTabBody(classroom: ClassroomAttendance?) {
    if (classroom == null) {
        TabEmptyState(
            title = stringResource(R.string.attendance_no_classroom_detection),
            body = stringResource(R.string.attendance_easystaff_no_records),
        )
        return
    }

    Column(
        modifier = Modifier
            .fillSheetPage()
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        AttendanceRing(
            progress = (classroom.attendancePercentage / 100.0).toFloat(),
            headline = "${classroom.attendancePercentage.roundToInt()}%",
            caption = stringResource(R.string.registry_caption_frequenza),
            footnote = classroom.minRequiredPercentage()
                ?.let { stringResource(R.string.registry_footnote_minimum, it) },
            color = classroom.requirementColor(),
        )
    }
}

/**
 * Moodle tab: the ring rides the taken-sessions percentage. The register's raw total
 * (sessionstotal) is NOT shown: for group-based labs the module holds every turno's sessions,
 * so a perfect 10/10 attendance reads as a nonsensical 10/82 against it.
 */
@Composable
private fun RegisterTabBody(session: SessionAttendance) {
    if (session.loadFailed) {
        TabEmptyState(
            title = stringResource(R.string.attendance_register_load_failed_title),
            body = stringResource(R.string.attendance_register_load_failed),
        )
        return
    }
    val recorded = session.recordedPercentage
    if (recorded == null) {
        TabEmptyState(
            title = stringResource(R.string.attendance_no_detection_available),
            body = stringResource(R.string.attendance_register_no_records),
        )
        return
    }

    Column(
        modifier = Modifier
            .fillSheetPage()
            .verticalScroll(rememberScrollState()),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        AttendanceRing(
            progress = (recorded / 100.0).toFloat(),
            headline = "${recorded.roundToInt()}%",
            caption = stringResource(R.string.registry_caption_recorded),
            footnote = session.recordedSessions?.let {
                if (it == 1) stringResource(R.string.registry_recorded_one)
                else stringResource(R.string.registry_recorded_many, it)
            },
            color = MaterialTheme.colorScheme.primary,
        )
    }
}

/**
 * Requirement gate on the ring stroke: requirementProgressPercentage is progress towards the
 * course's minimum attendance for the exam, so 100 means the requirement is met.
 */
@Composable
private fun ClassroomAttendance.requirementColor(): Color =
    MaterialTheme.colorScheme.accentMark(
        if (requirementProgressPercentage >= 100.0) registryAccent(RegistryAccent.Success) else registryAccent(RegistryAccent.Warning),
    )

/**
 * EasyStaff exposes no minimum-attendance field, but conseguimento is frequenza measured
 * against it, so the threshold falls out as frequenza / conseguimento. Exact while the
 * requirement is unmet; once conseguimento saturates the bound degrades to the current
 * frequenza, which is still a true (if loose) "at most this" reading.
 */
private fun ClassroomAttendance.minRequiredPercentage(): Int? {
    if (requirementProgressPercentage <= 0.0) return null
    return (attendancePercentage / requirementProgressPercentage * 100.0).roundToInt()
}

/**
 * The hero of a tab: a big wavy ring with the headline value at its centre, in the same
 * expressive language as the percorso editorial header but scaled up to own the page. The
 * stroke is thicker than the default so the ring reads as a border at this size, and the wave
 * amplitude is pinned at full so the ring stays wavy even at 100% progress, where the default
 * amplitude flattens it to a plain circle and loses the expressive border.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun AttendanceRing(
    progress: Float,
    headline: String,
    caption: String,
    color: Color,
    footnote: String? = null,
) {
    val density = LocalDensity.current
    val stroke = remember(density) {
        Stroke(width = with(density) { 10.dp.toPx() }, cap = StrokeCap.Round)
    }
    Box(contentAlignment = Alignment.Center) {
        CircularWavyProgressIndicator(
            progress = { progress.coerceIn(0f, 1f) },
            modifier = Modifier.size(220.dp),
            color = color,
            trackColor = MaterialTheme.colorScheme.surfaceContainerHighest,
            stroke = stroke,
            trackStroke = stroke,
            amplitude = { 1f },
        )
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                text = headline,
                style = MaterialTheme.typography.displaySmallEmphasized,
            )
            Text(
                text = caption,
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            footnote?.let {
                Spacer(Modifier.height(6.dp))
                Text(
                    text = it,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

/** App-wide empty-state style, filling the tab's area so the pager stays stable. */
@Composable
private fun TabEmptyState(title: String, body: String) {
    Box(
        modifier = Modifier.fillSheetPage(),
    ) {
        EmptyState(
            icon = Icons.Outlined.EventBusy,
            title = title,
            body = body,
        )
    }
}
