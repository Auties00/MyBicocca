package it.attendance100.mybicocca.ui.screen.profile

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.ui.component.career.CareerSwitch

/** Test tags of [ProfileModalPage]. */
object ProfileModalTestTags {
    const val ROOT = "profile_modal"
    const val EXIT = "profile_modal_exit"
}

/**
 * The Profile as a page of the account sheet: it rises over the roster like the add-account
 * sign-in, and the tapped account card becomes its exit button ([exitMorph]). The body is the
 * profile of the career in view (badge, statistics, trend) with the career switch at its foot.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileModalPage(
    viewModel: ProfileViewModel,
    onExit: () -> Unit,
    modifier: Modifier = Modifier,
    exitMorph: Modifier = Modifier,
    exitArrow: Modifier = Modifier,
) {
    val view by viewModel.careers.collectAsStateWithLifecycle()
    val isRefreshing by viewModel.isRefreshing.collectAsStateWithLifecycle()

    Column(modifier.testTag(ProfileModalTestTags.ROOT)) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 8.dp, end = 8.dp, top = 8.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            ProfileExitButton(onClick = onExit, morphModifier = exitMorph, arrowModifier = exitArrow)
            Column(Modifier.weight(1f)) {
                Text(
                    text = stringResource(R.string.screen_title_profile),
                    style = MaterialTheme.typography.titleLargeEmphasized,
                    fontWeight = FontWeight.SemiBold,
                )
                view?.let { current ->
                    Text(
                        text = careerSubtitle(current),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
        PullToRefreshBox(
            isRefreshing = isRefreshing,
            onRefresh = { viewModel.refresh() },
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) {
            ProfileContent(modifier = Modifier.fillMaxSize(), viewModel = viewModel)
        }
        view?.takeIf { it.switchable }?.let { current ->
            CareerSwitch(
                view = current,
                onSelect = viewModel::showCareer,
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 12.dp),
            )
        }
        Box(Modifier.windowInsetsPadding(WindowInsets.navigationBars))
    }
}

/** "Informatica L · attiva": which career the profile shows, and whether it is still open. */
@Composable
private fun careerSubtitle(view: CareerInView): String {
    val state = stringResource(if (view.isClosed) R.string.career_state_inactive else R.string.career_state_active)
    return "${view.name} · ${state.lowercase()}"
}

/** The round up-arrow in the Profile's corner that returns to the roster. */
@Composable
private fun ProfileExitButton(
    onClick: () -> Unit,
    morphModifier: Modifier,
    arrowModifier: Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    OutlinedButton(
        onClick = { haptic.tap(); onClick() },
        shape = CircleShape,
        colors = ButtonDefaults.outlinedButtonColors(contentColor = scheme.onSurface),
        border = BorderStroke(1.dp, scheme.outlineVariant),
        contentPadding = ButtonDefaults.TextButtonContentPadding,
        modifier = Modifier
            .then(morphModifier)
            .size(48.dp)
            .testTag(ProfileModalTestTags.EXIT),
    ) {
        Icon(
            imageVector = Icons.Rounded.ArrowUpward,
            contentDescription = stringResource(R.string.profile_close),
            modifier = arrowModifier,
        )
    }
}
