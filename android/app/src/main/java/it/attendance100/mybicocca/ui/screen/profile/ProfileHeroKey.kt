package it.attendance100.mybicocca.ui.screen.profile

import androidx.compose.animation.BoundsTransform
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.core.tween
import it.attendance100.mybicocca.ui.component.modal.SheetMotion

/** Shared bounds curve matched to [SheetMotion.HERO_EXPAND_MS] so hero flight and modal expansion stay in phase. */
@OptIn(ExperimentalSharedTransitionApi::class)
internal val ProfileHeroBoundsTransform = BoundsTransform { _, _ ->
    tween(
        durationMillis = SheetMotion.HERO_EXPAND_MS,
        easing = SheetMotion.HeroExpandEasing,
    )
}
