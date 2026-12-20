package it.attendance100.mybicocca.ui.component.career

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.ui.component.modal.SheetMessage

/** Test tags of a closed career's empty state. */
object ClosedCareerTestTags {
    const val MESSAGE = "closed_career_message"
}

/** "Matematica L è inattiva": the title of a closed career's empty state. */
@Composable
fun closedCareerTitle(view: CareerInView): String = stringResource(R.string.career_closed_title, view.name)

/** The header subtitle of a sheet that still lists a closed career's data. */
@Composable
fun closedCareerSubtitle(): String = stringResource(R.string.career_closed_read_only)

/**
 * A sheet's empty state for a closed career: [icon] in the usual shaped chip, the career named
 * inactive and [body] saying what is left of it.
 */
@Composable
fun ClosedCareerMessage(
    view: CareerInView,
    icon: ImageVector,
    body: String,
    modifier: Modifier = Modifier,
) {
    SheetMessage(
        icon = icon,
        title = closedCareerTitle(view),
        body = body,
        modifier = modifier.testTag(ClosedCareerTestTags.MESSAGE),
    )
}
