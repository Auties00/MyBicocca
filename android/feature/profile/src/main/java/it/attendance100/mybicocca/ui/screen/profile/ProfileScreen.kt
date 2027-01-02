package it.attendance100.mybicocca.ui.screen.profile

import android.annotation.SuppressLint
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.ui.component.career.CareerSwitch
import it.attendance100.mybicocca.ui.component.career.rememberCareerPagerState
import it.attendance100.mybicocca.ui.component.modal.LocalFixedHeightSheet
import it.attendance100.mybicocca.ui.component.modal.LocalSheetPageMaxHeight
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.component.modal.SheetMotion
import it.attendance100.mybicocca.ui.component.screen.LoadAfterSignIn
import it.attendance100.mybicocca.ui.component.screen.TrackScreenContent
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.route.screenName
import it.attendance100.mybicocca.ui.navigation.transitions.LocalAnimatedContentScope

/**
 * The Profile modal page: the badge, statistics and trend of each career, one page per career
 * swiped through or picked in the career switch at its foot, behind a pull-to-refresh that
 * re-syncs the transcript of the career in view while cached content stays on screen.
 *
 * When expanded in-sheet from the wrap-content account switcher, reserves [SheetHeight.FULL_FRACTION] from
 * frame 0 so the sheet height morphs smoothly in lockstep with the shared-element badge hero.
 */
@SuppressLint("ConfigurationScreenWidthHeight")
@Composable
fun ProfileScreen(
    viewModel: ProfileViewModel,
    modifier: Modifier = Modifier,
) {
    val view by viewModel.careers.collectAsStateWithLifecycle()
    val pager = view?.let { rememberCareerPagerState(it, viewModel::showCareer) }
    val fixedHeight = LocalFixedHeightSheet.current
    val maxPageHeight = LocalSheetPageMaxHeight.current
    val animatedScope = LocalAnimatedContentScope.current

    TrackScreenContent(SheetRoute.Profile.screenName, viewModel.stats, viewModel.syncStatus, cached = true)
    LoadAfterSignIn(AccountService.ESSE3) { viewModel.refresh() }

    val sizeModifier = if (fixedHeight) {
        Modifier.fillMaxSize()
    } else {
        val desired = LocalConfiguration.current.screenHeightDp.dp * SheetHeight.FULL_FRACTION
        val targetHeight = maxPageHeight?.let { minOf(desired, it) } ?: desired
        Modifier
            .fillMaxWidth()
            .height(targetHeight)
    }

    val footerTransition = if (animatedScope != null) {
        with(animatedScope) {
            Modifier.animateEnterExit(
                enter = fadeIn(tween(280, delayMillis = 180, easing = SheetMotion.HeroExpandEasing)) +
                    slideInVertically(tween(380, delayMillis = 140, easing = SheetMotion.HeroExpandEasing)) { it / 2 },
                exit = fadeOut(tween(120)) +
                    slideOutVertically(tween(180)) { it / 2 },
            )
        }
    } else {
        Modifier
    }

    Column(modifier.then(sizeModifier)) {
        ProfileContent(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            viewModel = viewModel,
            pager = pager,
        )
        pager?.takeIf { it.view.several }?.let { state ->
            CareerSwitch(
                state = state,
                modifier = Modifier
                    .then(footerTransition)
                    .padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 12.dp),
            )
        }
    }
}
