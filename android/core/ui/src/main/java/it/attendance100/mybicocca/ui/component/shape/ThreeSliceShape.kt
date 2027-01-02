package it.attendance100.mybicocca.ui.component.shape

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import kotlin.math.roundToInt

/**
 * Procedural serrated receipt/ticket [Shape]: adapts the number of sawtooth teeth to any width
 * so every tooth keeps clean proportions and uniform border thickness across compact phones,
 * cover displays, unfolded foldables, and tablets.
 *
 * When [topComplementary] is true (used by the PagoPA stub below an invoice), the top teeth shift
 * by half a pitch so its peaks interlock cleanly with the valleys of a standard bottom edge.
 */
class ThreeSliceShape(
    private val topToothHeightDp: Dp,
    private val bottomToothHeightDp: Dp,
    private val topComplementary: Boolean = false,
    private val bottomComplementary: Boolean = false,
    private val targetToothWidthDp: Dp = DefaultToothWidth,
) : Shape {

    override fun createOutline(
        size: Size,
        layoutDirection: LayoutDirection,
        density: Density,
    ): Outline {
        val topH = with(density) { topToothHeightDp.toPx() }.coerceAtMost(size.height / 2f)
        val bottomH = with(density) { bottomToothHeightDp.toPx() }.coerceAtMost(size.height / 2f)
        val targetW = with(density) { targetToothWidthDp.toPx() }.coerceAtLeast(1f)
        return Outline.Generic(
            buildReceiptPath(
                size = size,
                topToothHeightPx = topH,
                bottomToothHeightPx = bottomH,
                topComplementary = topComplementary,
                bottomComplementary = bottomComplementary,
                targetToothWidthPx = targetW,
            ),
        )
    }

    companion object {
        val DefaultToothWidth: Dp = 18.dp
    }
}

private fun buildReceiptPath(
    size: Size,
    topToothHeightPx: Float,
    bottomToothHeightPx: Float,
    topComplementary: Boolean,
    bottomComplementary: Boolean,
    targetToothWidthPx: Float,
): Path {
    val path = Path()
    if (size.width <= 0f || size.height <= 0f) return path

    val teeth = (size.width / targetToothWidthPx).roundToInt().coerceAtLeast(4)
    val toothWidth = size.width / teeth
    val halfTooth = toothWidth / 2f

    // Top serrated edge (left -> right)
    if (topToothHeightPx <= 0f) {
        path.moveTo(0f, 0f)
        path.lineTo(size.width, 0f)
    } else if (!topComplementary) {
        // Standard edge: peaks at outer corners (y = 0), valleys at tooth midpoints (y = topH).
        path.moveTo(0f, 0f)
        for (i in 0 until teeth) {
            val x0 = i * toothWidth
            path.lineTo(x0 + halfTooth, topToothHeightPx)
            path.lineTo(x0 + toothWidth, 0f)
        }
    } else {
        // Complementary edge: valleys at outer corners (y = topH), peaks at midpoints (y = 0)
        // so it interlocks tooth-for-tooth with a standard bottom edge of the same width.
        path.moveTo(0f, topToothHeightPx)
        for (i in 0 until teeth) {
            val x0 = i * toothWidth
            path.lineTo(x0 + halfTooth, 0f)
            path.lineTo(x0 + toothWidth, topToothHeightPx)
        }
    }

    // Right edge down to bottom start
    val bottomRightY = if (bottomToothHeightPx > 0f && bottomComplementary) {
        size.height - bottomToothHeightPx
    } else {
        size.height
    }
    path.lineTo(size.width, bottomRightY)

    // Bottom serrated edge (right -> left)
    if (bottomToothHeightPx <= 0f) {
        path.lineTo(0f, size.height)
    } else if (!bottomComplementary) {
        // Standard bottom edge: peaks down at corners (y = h), valleys up at midpoints (y = h - bottomH).
        for (i in (teeth - 1) downTo 0) {
            val x0 = i * toothWidth
            path.lineTo(x0 + halfTooth, size.height - bottomToothHeightPx)
            path.lineTo(x0, size.height)
        }
    } else {
        for (i in (teeth - 1) downTo 0) {
            val x0 = i * toothWidth
            path.lineTo(x0 + halfTooth, size.height)
            path.lineTo(x0, size.height - bottomToothHeightPx)
        }
    }

    path.close()
    return path
}

/**
 * A ticket/receipt-style card with procedurally generated sawtooth top and bottom edges, a crisp
 * uniform-width [stroke], and a tinted [fill]. Renders identically at every screen width without
 * stretching side borders or cropping teeth.
 *
 * Passing `R.drawable.border_comp_outer` for [topSliceRes] or [bottomSliceRes] enables the
 * complementary (interlocking) tooth phase on that edge so two adjacent cards fit together like
 * tear-off halves of one receipt.
 */
@Composable
fun DynamicCard(
    topSliceRes: Int,
    midSliceRes: Int,
    bottomSliceRes: Int,
    sliceTopHeightDp: Dp,
    sliceBottomHeightDp: Dp,
    modifier: Modifier = Modifier,
    topSliceRes2: Int? = null,
    midSliceRes2: Int? = null,
    bottomSliceRes2: Int? = null,
    stroke: Color? = null,
    fill: Color? = null,
    strokeWidth: Dp = 1.5.dp,
    onClick: (() -> Unit)? = null,
    content: @Composable BoxScope.() -> Unit,
) {
    @Suppress("UNUSED_VARIABLE")
    val unusedLegacySlices = arrayOf(midSliceRes, topSliceRes2, midSliceRes2, bottomSliceRes2)
    val topComplementary = topSliceRes == R.drawable.border_comp_outer
    val bottomComplementary = bottomSliceRes == R.drawable.border_comp_outer
    val haptic = rememberHapticManager()

    val receiptShape = remember(sliceTopHeightDp, sliceBottomHeightDp, topComplementary, bottomComplementary) {
        ThreeSliceShape(
            topToothHeightDp = sliceTopHeightDp,
            bottomToothHeightDp = sliceBottomHeightDp,
            topComplementary = topComplementary,
            bottomComplementary = bottomComplementary,
        )
    }

    val borderModifier = if (stroke != null && stroke != Color.Transparent) {
        Modifier.drawWithContent {
            drawContent()
            val topH = sliceTopHeightDp.toPx().coerceAtMost(size.height / 2f)
            val bottomH = sliceBottomHeightDp.toPx().coerceAtMost(size.height / 2f)
            val targetW = ThreeSliceShape.DefaultToothWidth.toPx().coerceAtLeast(1f)
            val borderPath = buildReceiptPath(
                size = size,
                topToothHeightPx = topH,
                bottomToothHeightPx = bottomH,
                topComplementary = topComplementary,
                bottomComplementary = bottomComplementary,
                targetToothWidthPx = targetW,
            )
            // The hosting Surface clips to receiptShape, so doubling strokeWidth paints an exact
            // uniform inner border of `strokeWidth` along every tooth and side edge.
            drawPath(
                path = borderPath,
                color = stroke,
                style = Stroke(
                    width = strokeWidth.toPx() * 2f,
                    miter = 4f,
                    join = StrokeJoin.Miter,
                ),
            )
        }
    } else {
        Modifier
    }

    val resolvedFill = fill ?: Color.Transparent
    val cardContent: @Composable () -> Unit = {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .then(borderModifier)
                .defaultMinSize(minHeight = sliceTopHeightDp + sliceBottomHeightDp + 25.dp)
                .padding(top = sliceTopHeightDp, bottom = sliceBottomHeightDp),
        ) {
            content()
        }
    }

    if (onClick != null) {
        Surface(
            modifier = modifier,
            shape = receiptShape,
            onClick = {
                haptic.tap()
                onClick()
            },
            color = resolvedFill,
            content = cardContent,
        )
    } else {
        Surface(
            modifier = modifier,
            shape = receiptShape,
            color = resolvedFill,
            content = cardContent,
        )
    }
}
