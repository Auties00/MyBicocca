package it.attendance100.mybicocca.ui.component.modal

import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp

/** Minimum height of a loading, empty or error state in a sheet that sizes itself to its pages. */
private val WrappedSheetStateMinHeight = 240.dp

/**
 * A sheet page's root: the whole sheet when it has a fixed height, or the full width at the page's
 * own height when the sheet sizes itself to its pages ([LocalFixedHeightSheet] false).
 */
@Composable
fun Modifier.fillSheetPage(): Modifier =
    if (LocalFixedHeightSheet.current) fillMaxSize() else fillMaxWidth()

/** A loading, empty or error state: like [fillSheetPage], with room to stay readable in a sheet that sizes itself. */
@Composable
fun Modifier.fillSheetState(): Modifier =
    if (LocalFixedHeightSheet.current) fillMaxSize() else fillMaxWidth().heightIn(min = WrappedSheetStateMinHeight)

/**
 * A page body above a pinned footer: the rest of a fixed-height sheet, or its own height (up to the
 * room left) in a sheet that sizes itself, so a short page doesn't push its footer to the bottom.
 */
@Composable
fun Modifier.sheetBodyWeight(scope: ColumnScope): Modifier =
    with(scope) { this@sheetBodyWeight.weight(1f, fill = LocalFixedHeightSheet.current) }

/**
 * Rounds the edges a sheet page's scrolling content passes under, like the Services list: the top
 * corners, or all four when a pinned footer sits under the scrolling area ([aboveFooter]). Goes
 * after the side padding and before the scroll.
 */
fun Modifier.sheetScrollClip(aboveFooter: Boolean = false): Modifier =
    clip(if (aboveFooter) SheetScrollShapeAll else SheetScrollShapeTop)

private val SheetScrollShapeTop = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)
private val SheetScrollShapeAll = RoundedCornerShape(24.dp)
