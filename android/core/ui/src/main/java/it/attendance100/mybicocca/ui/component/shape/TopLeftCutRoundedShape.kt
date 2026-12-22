package it.attendance100.mybicocca.ui.component.shape
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp

data class TopLeftCutRoundedCornerShape(
    val cornerRadius: Dp = 16.dp,
    val cutWidth: Dp = 24.dp,  // Distance from top-left along the top edge
    val cutHeight: Dp = 24.dp, // Distance from top-left along the left edge
) : Shape {
    override fun createOutline(
        size: Size,
        layoutDirection: LayoutDirection,
        density: Density,
    ): Outline {
        val width = size.width
        val height = size.height

        val cutW = with(density) { cutWidth.toPx() }.coerceIn(0f, width)
        val cutH = with(density) { cutHeight.toPx() }.coerceIn(0f, height)
        val rawRadius = with(density) { cornerRadius.toPx() }.coerceAtLeast(0f)

        // Clamp radius so it never overlaps the cut or adjacent rounded corners
        val r = rawRadius
            .coerceAtMost(minOf(width - cutW, height - cutH, width / 2f, height / 2f))
            .coerceAtLeast(0f)

        val path = Path().apply {
            // Start at the top cut point
            moveTo(cutW, 0f)

            // Top edge -> Top-right rounded corner
            lineTo(width - r, 0f)
            if (r > 0f) {
                arcTo(
                    rect = Rect(width - 2 * r, 0f, width, 2 * r),
                    startAngleDegrees = -90f,
                    sweepAngleDegrees = 90f,
                    forceMoveTo = false,
                )
            }

            // Right edge -> Bottom-right rounded corner
            lineTo(width, height - r)
            if (r > 0f) {
                arcTo(
                    rect = Rect(width - 2 * r, height - 2 * r, width, height),
                    startAngleDegrees = 0f,
                    sweepAngleDegrees = 90f,
                    forceMoveTo = false,
                )
            }

            // Bottom edge -> Bottom-left rounded corner
            lineTo(r, height)
            if (r > 0f) {
                arcTo(
                    rect = Rect(0f, height - 2 * r, 2 * r, height),
                    startAngleDegrees = 90f,
                    sweepAngleDegrees = 90f,
                    forceMoveTo = false,
                )
            }

            // Left edge -> Left cut point, then close diagonally to (cutW, 0f)
            lineTo(0f, cutH)
            close()
        }

        return Outline.Generic(path)
    }
}