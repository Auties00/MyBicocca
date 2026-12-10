package it.attendance100.mybicocca.ui.screen.profile

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.ui.component.career.CareerSwitch
import it.attendance100.mybicocca.ui.component.career.rememberCareerPagerState
import it.attendance100.mybicocca.ui.component.screen.TrackScreenContent
import it.attendance100.mybicocca.ui.navigation.route.AppRoute
import it.attendance100.mybicocca.ui.navigation.route.screenName

/**
 * The Profile page: the badge, statistics and trend of each career, one page per career swiped
 * through or picked in the career switch at its foot, behind a pull-to-refresh that re-syncs the
 * transcript of the career in view while cached content stays on screen.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileScreen(
    viewModel: ProfileViewModel,
    modifier: Modifier = Modifier,
) {
    val view by viewModel.careers.collectAsStateWithLifecycle()
    val isRefreshing by viewModel.isRefreshing.collectAsStateWithLifecycle()
    val pager = view?.let { rememberCareerPagerState(it, viewModel::showCareer) }
    TrackScreenContent(AppRoute.Profile.screenName, viewModel.stats, viewModel.syncStatus, cached = true)

    Column(modifier) {
        PullToRefreshBox(
            isRefreshing = isRefreshing,
            onRefresh = { viewModel.refresh() },
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) {
            ProfileContent(modifier = Modifier.fillMaxSize(), viewModel = viewModel, pager = pager)
        }
        pager?.let { state ->
            CareerSwitch(
                state = state,
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 12.dp),
            )
        }
        Box(Modifier.windowInsetsPadding(WindowInsets.navigationBars))
    }
}
