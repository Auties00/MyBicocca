package it.attendance100.mybicocca.ui.component.career

import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

/** Test tags of a closed career's empty state. */
object ClosedCareerTestTags {
    const val MESSAGE = "closed_career_message"
    const val SWITCH = "closed_career_switch"
}

/** "Matematica L è inattiva": the title of a closed career's empty state. */
@Composable
fun closedCareerTitle(view: CareerInView): String = stringResource(R.string.career_closed_title, view.name)

/** The header subtitle of a sheet that still lists a closed career's data. */
@Composable
fun closedCareerSubtitle(): String = stringResource(R.string.career_closed_read_only)

/**
 * The "Passa a <open career>" button for an empty state's action slot, or null when the account
 * has no open career to switch to.
 */
fun closedCareerAction(view: CareerInView, onSwitch: (CareerId) -> Unit): (@Composable () -> Unit)? {
    val target = view.newestOpen ?: return null
    return { ClosedCareerSwitchButton(name = view.nameOf(target), onClick = { onSwitch(target.id) }) }
}

/**
 * A sheet's empty state for a closed career: [icon] in the usual shaped chip, the career named
 * inactive, [body] saying what is left of it, and the switch to the newest open career.
 */
@Composable
fun ClosedCareerMessage(
    view: CareerInView,
    icon: ImageVector,
    body: String,
    onSwitch: (CareerId) -> Unit,
    modifier: Modifier = Modifier,
) {
    SheetMessage(
        icon = icon,
        title = closedCareerTitle(view),
        body = body,
        action = closedCareerAction(view, onSwitch),
        modifier = modifier.testTag(ClosedCareerTestTags.MESSAGE),
    )
}

@Composable
private fun ClosedCareerSwitchButton(name: String, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val dark = LocalDarkTheme.current
    Button(
        onClick = { haptic.tap(); onClick() },
        colors = ButtonDefaults.buttonColors(
            containerColor = if (dark) scheme.primaryContainer else scheme.primary,
            contentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
        ),
        modifier = Modifier.testTag(ClosedCareerTestTags.SWITCH),
    ) {
        Text(text = stringResource(R.string.career_closed_switch, name), fontWeight = FontWeight.SemiBold)
    }
}
