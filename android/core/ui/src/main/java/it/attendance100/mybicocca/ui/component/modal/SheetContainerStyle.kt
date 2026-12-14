package it.attendance100.mybicocca.ui.component.modal

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.dp

/**
 * Ergonomic one-handed height bounds for fixed-height modal bottom sheets.
 *
 * The app has two kinds of modals: wrap-content sheets (`heightFraction = null`) that hug their
 * content, and fixed-height sheets that occupy one consistent height across pages and segmented
 * sections. Fixed-height sheets target the upper edge of comfortable average one-handed thumb
 * reach (~60% of screen height, capped at [MAX_REACH] ≈ 89 mm on tall phones and tablets),
 * measured for the *entire* visible sheet (drag handle + body + bottom window inset) so the
 * header actions and drag handle remain reachable without shifting grip.
 */
object SheetHeight {
    /** Total visible modal height as a fraction of screen height (~60%, comfortable one-handed reach). */
    const val FIXED = 0.60f

    /** Physical cap (~89 mm at 160 dpi) so fixed modals stay one-hand reachable on extra-tall screens and tablets. */
    val MAX_REACH = 560.dp

    /** Full-height modal fraction reserved for custom-animated full-screen sheets (e.g. Profile hero expand). */
    const val FULL = 0.86f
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
 * @param heightFraction fixed total modal height as a fraction of screen height (defaulting to
 * [SheetHeight.FIXED]), or `null` to opt out of fixed height and wrap the content instead.
 */
class SheetContainerStyle(
    val shape: Shape? = null,
    val dragToDismiss: Boolean = true,
    val firmDrag: Boolean = false,
    val heightFraction: Float? = DefaultSheetHeightFraction,
    val dragHandle: (@Composable () -> Unit)? = null,
    val hideDragHandle: Boolean = false,
    val inlineDragHandle: Boolean = false,
    val contentWindowInsets: (@Composable () -> WindowInsets)? = null,
    val scrimColor: Color? = null,
)
