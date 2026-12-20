package it.attendance100.mybicocca.ui.screen.settings.subscreen.settingsHaptic

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.ui.component.search.LocalSearchSquiggleState
import it.attendance100.mybicocca.ui.component.search.SearchScrollFocusBox
import it.attendance100.mybicocca.ui.component.setting.SettingSwitchTile
import it.attendance100.mybicocca.ui.component.search.drawTitleSearchSquiggle
import it.attendance100.mybicocca.ui.navigation.SearchFocusTargets
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute

/**
 * The "Vibrazione" settings page ([SheetRoute.SettingsHaptic]): a single toggle that enables or
 * disables all haptic feedback app-wide. The change propagates instantly — the [HapticManager]
 * reads the setting on every call, so the very next interaction reflects the new preference.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun SettingsHapticPage(
    viewModel: SettingsHapticViewModel = hiltViewModel(),
) {
    val enabled by viewModel.enabled.collectAsStateWithLifecycle()

    val scrollState = rememberScrollState()
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(scrollState)
            .padding(bottom = 32.dp),
    ) {
        Spacer(Modifier.height(4.dp))
        SearchScrollFocusBox(
            targetKey = SearchFocusTargets.HAPTIC_TOGGLE,
            scrollState = scrollState,
            shape = RectangleShape,
        ) {
            SettingSwitchTile(
                title = stringResource(R.string.settings_haptic_toggle_title),
                subtitle = stringResource(R.string.settings_haptic_toggle_subtitle),
                checked = enabled,
                onCheckedChange = viewModel::setEnabled,
                forceHaptic = true,
            )
        }
    }
}
