package it.attendance100.mybicocca.ui.component.career

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

/** Test tags of [ClosedCareerNotice]. */
object ClosedCareerNoticeTestTags {
    const val ROOT = "closed_career_notice"
    const val SWITCH = "closed_career_notice_switch"
}

/**
 * Why a sheet's actions are off while a closed career is in view: [message] says what is left on
 * the page, and when the account has an open career a button switches to it. Draws nothing while
 * the career in view is open.
 */
@Composable
fun ClosedCareerNotice(
    view: CareerInView,
    message: String,
    onSwitch: (CareerId) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (!view.isClosed) return
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val target = view.newestOpen
    val dark = LocalDarkTheme.current
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = scheme.secondaryContainer,
        contentColor = scheme.onSecondaryContainer,
        modifier = modifier
            .fillMaxWidth()
            .testTag(ClosedCareerNoticeTestTags.ROOT),
    ) {
        Column(
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = if (target != null) 10.dp else 14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                Icon(
                    imageVector = Icons.Outlined.Info,
                    contentDescription = null,
                    modifier = Modifier.size(20.dp),
                )
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.weight(1f),
                )
            }
            if (target != null) {
                Button(
                    onClick = { haptic.tap(); onSwitch(target.id) },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (dark) scheme.primaryContainer else scheme.primary,
                        contentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
                    ),
                    modifier = Modifier
                        .align(Alignment.End)
                        .testTag(ClosedCareerNoticeTestTags.SWITCH),
                ) {
                    Text(
                        text = stringResource(R.string.career_closed_switch, view.nameOf(target)),
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
}
