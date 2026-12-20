package it.attendance100.mybicocca.ui.component.modal

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.dp

/**
 * Sizing behaviour for a [PredictiveModalBottomSheet].
 *
 * Every modal explicitly or implicitly picks one of these modes:
 * - [WrapContent]: hugs its content naturally up to the available viewport height.
 * - [Fixed] (default): ergonomic one-handed reach ([DEFAULT_FRACTION] of screen height, capped at
 *   [MAX_REACH] ≈ 89 mm on tall phones and tablets, measured for the *entire* visible sheet: drag
 *   handle + body + bottom window inset).
 * - [FullScreen]: expands to the full available sheet height without the one-handed reach cap.
 * - [Fraction]: pins the sheet to an explicit screen-height fraction in `0f..1f` (fractions at or
 *   below [DEFAULT_FRACTION] keep the [MAX_REACH] cap and chrome subtraction; taller fractions size
 *   the body directly to `screenHeight * fraction`, e.g. [Full]).
 */
sealed interface SheetHeight {
    /** Sizes the sheet to its content naturally, up to the available viewport height. */
    data object WrapContent : SheetHeight

    /** Pins the sheet to comfortable one-handed reach (~60% of screen height, capped at [MAX_REACH]). */
    data object Fixed : SheetHeight

    /** Pins the sheet to the full available height without the one-handed reach cap. */
    data object FullScreen : SheetHeight

    /** Pins the sheet to a custom [fraction] of screen height (`0f..1f`). */
    data class Fraction(val fraction: Float) : SheetHeight {
        init {
            require(fraction in 0f..1f) { "SheetHeight fraction must be in 0f..1f, was $fraction" }
        }
    }

    companion object {
        /** Total visible modal height as a fraction of screen height (~60%, comfortable one-handed reach). */
        const val DEFAULT_FRACTION = 0.60f

        /** Physical cap (~89 mm at 160 dpi) so fixed modals stay one-hand reachable on extra-tall screens and tablets. */
        val MAX_REACH = 560.dp

        /** Full-height modal fraction reserved for custom-animated full-screen sheets (e.g. Profile hero expand). */
        const val FULL_FRACTION = 0.86f

        /** Convenience preset for tall hero-expanding sheets ([FULL_FRACTION] of screen height). */
        val Full: SheetHeight = Fraction(FULL_FRACTION)
    }
}

/**
 * Container look of a sheet, for sheets with their own visual identity or sizing mode (e.g. the
 * account switcher's large corners, inline handle and wrap-content height). Unset values keep the
 * app's standard sheet.
 *
 * @param dragToDismiss false for a sheet that a swipe down must not close (a long flow, where
 * scrolling up through a page too eagerly would drop it); back and the scrim still close it.
 * @param firmDrag a swipe down closes the sheet only when it is clearly meant to: a longer pull or
 * a quick fling; a short or slow one springs back.
 * @param height sizing behaviour of the modal sheet (defaulting to [SheetHeight.Fixed]).
 */
class SheetContainerStyle(
    val shape: Shape? = null,
    val dragToDismiss: Boolean = true,
    val firmDrag: Boolean = false,
    val height: SheetHeight = SheetHeight.Fixed,
    val dragHandle: (@Composable () -> Unit)? = null,
    val hideDragHandle: Boolean = false,
    val inlineDragHandle: Boolean = false,
    val contentWindowInsets: (@Composable () -> WindowInsets)? = null,
    val scrimColor: Color? = null,
)
