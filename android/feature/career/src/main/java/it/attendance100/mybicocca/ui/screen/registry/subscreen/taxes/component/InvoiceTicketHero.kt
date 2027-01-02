package it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.component

import androidx.compose.animation.BoundsTransform
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.tax.InvoiceId
import it.attendance100.mybicocca.ui.component.modal.SheetMotion
import it.attendance100.mybicocca.ui.navigation.transitions.LocalAnimatedContentScope
import it.attendance100.mybicocca.ui.navigation.transitions.LocalSharedTransitionScope
import it.attendance100.mybicocca.ui.navigation.transitions.SharedElementKey

@OptIn(ExperimentalSharedTransitionApi::class)
private val TicketBoundsTransform = BoundsTransform { _, _ ->
    tween(durationMillis = SheetMotion.HERO_EXPAND_MS, easing = SheetMotion.HeroExpandEasing)
}

/** The overlay draws above the sheet's header, so a ticket scrolled under it is cut at the page's top. */
@OptIn(ExperimentalSharedTransitionApi::class)
private val BelowHeaderClip = object : SharedTransitionScope.OverlayClip {
    private val path = Path()

    override fun getClipPath(
        sharedContentState: SharedTransitionScope.SharedContentState,
        bounds: Rect,
        layoutDirection: LayoutDirection,
        density: Density,
    ): Path = path.apply {
        reset()
        addRect(Rect(bounds.left, 0f, bounds.right, bounds.bottom.coerceAtLeast(0f)))
    }
}

/**
 * The pagoPA stub under the detail ticket: it arrives once the ticket has mostly unrolled and slides
 * off downwards on the way back. Drawn in the overlay, or the leaving page's quick fade would hide
 * it before it moved.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun Modifier.invoiceStubMotion(): Modifier {
    val shared = LocalSharedTransitionScope.current ?: return this
    val visibility = LocalAnimatedContentScope.current ?: return this
    // The overlay escapes the page's scroll clip: keep what is scrolled under the header cut off.
    var hiddenTop by remember { mutableFloatStateOf(0f) }
    val overlayed = with(shared) {
        this@invoiceStubMotion
            .onGloballyPositioned { hiddenTop = (it.boundsInRoot().top - it.positionInRoot().y).coerceAtLeast(0f) }
            .renderInSharedTransitionScopeOverlay(zIndexInOverlay = 3f)
            .drawWithContent {
                clipRect(left = -size.width, top = hiddenTop, right = size.width * 2, bottom = size.height * 4) {
                    this@drawWithContent.drawContent()
                }
            }
    }
    return with(visibility) {
        overlayed.animateEnterExit(
            enter = fadeIn(tween(220, delayMillis = 200, easing = SheetMotion.HeroExpandEasing)) +
                slideInVertically(tween(320, delayMillis = 180, easing = SheetMotion.HeroExpandEasing)) { it / 4 },
            exit = fadeOut(tween(SheetMotion.HERO_EXPAND_MS / 2)) +
                slideOutVertically(tween(SheetMotion.HERO_EXPAND_MS, easing = SheetMotion.HeroExpandEasing)) { it },
        )
    }
}

/**
 * Marks the list row and the detail ticket as one element. The bounds are remeasured, not scaled,
 * so the text never stretches and the bottom teeth travel down as the ticket unrolls. Neither side
 * fades: the [detail] one is drawn on top throughout and is simply clipped shorter on the way back.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun Modifier.invoiceTicketHero(careerId: CareerId?, invoiceId: InvoiceId, detail: Boolean): Modifier {
    val shared = LocalSharedTransitionScope.current ?: return this
    val visibility = LocalAnimatedContentScope.current ?: return this
    return with(shared) {
        this@invoiceTicketHero.sharedBounds(
            sharedContentState = rememberSharedContentState(SharedElementKey.InvoiceTicket(careerId, invoiceId.value)),
            animatedVisibilityScope = visibility,
            enter = EnterTransition.None,
            exit = ExitTransition.None,
            resizeMode = SharedTransitionScope.ResizeMode.RemeasureToBounds,
            zIndexInOverlay = if (detail) 2f else 1f,
            boundsTransform = TicketBoundsTransform,
            clipInOverlayDuringTransition = BelowHeaderClip,
        )
    }
}
