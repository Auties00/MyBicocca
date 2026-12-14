package it.attendance100.mybicocca.ui.component.modal

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape

/**
 * Fixed height tiers for modal bottom sheets (fraction of screen height occupied by the sheet body,
 * clamped to incoming constraints when the IME or landscape viewport shrinks it).
 *
 * Each modal group chooses the tier that matches its content so every nested page and segmented
 * section inside that group stays at one steady height without resizing, while different modal
 * groups stay proportioned to what they hold.
 */
object SheetHeight {
    /** Single-control sheets and tiny confirm/quantity pickers (e.g. Haptic, Address, Quantity). */
    const val TINY = 0.30f

    /** Compact choosers and external hand-off sheets (e.g. Language, Quality, Link, Office, File open). */
    const val COMPACT = 0.42f

    /** Medium forms, event details, and map overlays that keep context visible above. */
    const val MEDIUM = 0.55f

    /** Standard list/detail pairs and medium settings sheets (e.g. Appearance, Security, File associations, Enrollments, ISEE, Deadlines). */
    const val STANDARD = 0.66f

    /** Rich multi-page flows, wizards, and tabbed sheets (default: Calendars, Appelli, Taxes, Mensa, Library, Forum, etc.). */
    const val TALL = 0.78f

    /** Full-height reference sheets (e.g. About / What's New / Version history). */
    const val FULL = 0.86f
}

/**
 * Container look of a sheet, for sheets with their own visual identity or height tier (e.g. the
 * account switcher's large corners, custom handle and wrap-content height). Unset values keep the
 * app's standard sheet.
 *
 * @param dragToDismiss false for a sheet that a swipe down must not close (a long flow, where
 * scrolling up through a page too eagerly would drop it); back and the scrim still close it.
 * @param firmDrag a swipe down closes the sheet only when it is clearly meant to: a longer pull or
 * a quick fling; a short or slow one springs back.
 * @param heightFraction fixed body height as a fraction of screen height (see [SheetHeight]), or
 * `null` to opt out of fixed height and wrap the content instead (used by the account switcher).
 */
class SheetContainerStyle(
    val shape: Shape? = null,
    val dragToDismiss: Boolean = true,
    val firmDrag: Boolean = false,
    val heightFraction: Float? = DefaultSheetHeightFraction,
    val dragHandle: (@Composable () -> Unit)? = null,
    val hideDragHandle: Boolean = false,
    val contentWindowInsets: (@Composable () -> WindowInsets)? = null,
    val scrimColor: Color? = null,
)
