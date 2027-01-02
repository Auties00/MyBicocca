package it.attendance100.mybicocca.ui.screen.calendar.subscreen.courseSpaces

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.courseselection.CalendarCourseSpace
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.ui.component.modal.LocalFixedHeightSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.screen.courseselection.spaceRoleLabel
import it.attendance100.mybicocca.ui.theme.accentText

/**
 * Pinned header of the space picker ([SheetRoute.CourseSpacePicker]): "Apri corso" over the
 * [count] of e-learning spaces, picked out in the brand colour.
 */
@Composable
fun courseSpacePickerHeader(count: Int): SheetHeaderSpec {
    val scheme = MaterialTheme.colorScheme
    val spaces = pluralStringResource(R.plurals.course_space_picker_count, count, count)
    val available = stringResource(R.string.course_picker_available)
    return SheetHeaderSpec(
        title = stringResource(R.string.course_picker_title),
        subtitle = buildAnnotatedString {
            withStyle(SpanStyle(color = scheme.accentText(), fontWeight = FontWeight.Bold)) { append(spaces) }
            append(" $available")
        },
    )
}

/**
 * Page choosing which e-learning space "Apri corso" opens when an event's course has several: its
 * own space and its modules, the student's stream, the course hosting a shared one
 * ([SheetRoute.CourseSpacePicker]). Picking a row hands its course id to [onPick].
 */
@Composable
fun CourseSpacePickerPage(
    spaces: List<CalendarCourseSpace>,
    onPick: (CourseId) -> Unit,
) {
    val fixedHeight = LocalFixedHeightSheet.current
    val maxListHeight = LocalConfiguration.current.screenHeightDp.dp * 0.68f
    LazyColumn(
        modifier = Modifier
            .then(if (fixedHeight) Modifier.fillMaxSize() else Modifier.fillMaxWidth().heightIn(max = maxListHeight))
            .padding(horizontal = 20.dp)
            .sheetScrollClip(),
        contentPadding = PaddingValues(top = 4.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        itemsIndexed(spaces, key = { _, space -> space.course.id.value }) { index, space ->
            SpaceRow(
                space = space,
                isFirst = index == 0,
                isLast = index == spaces.lastIndex,
                onClick = { onPick(space.course.id) },
            )
        }
    }
}

/**
 * One pickable space in the expressive grouped-list shape: large corners cap the group's ends,
 * tight ones sit where rows touch. An icon tile leads what the space is, over its name.
 */
@Composable
private fun SpaceRow(
    space: CalendarCourseSpace,
    isFirst: Boolean,
    isLast: Boolean,
    onClick: () -> Unit,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(
        topStart = if (isFirst) 20.dp else 6.dp,
        topEnd = if (isFirst) 20.dp else 6.dp,
        bottomStart = if (isLast) 20.dp else 6.dp,
        bottomEnd = if (isLast) 20.dp else 6.dp,
    )
    Surface(
        onClick = { haptic.tap(); onClick() },
        shape = shape,
        color = scheme.surfaceContainerHigh,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = scheme.surfaceContainerHighest,
                modifier = Modifier.size(40.dp),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Outlined.MenuBook,
                        contentDescription = null,
                        tint = scheme.onSurfaceVariant,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = spaceRoleLabel(space.role, space.unitCode, space.variant, space.studentsOwn, space.host),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.onSurface,
                )
                Text(
                    text = space.course.displayName,
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
