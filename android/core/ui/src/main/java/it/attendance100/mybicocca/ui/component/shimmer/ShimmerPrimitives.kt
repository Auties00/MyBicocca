package it.attendance100.mybicocca.ui.component.shimmer

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

enum class ShimmerBounds { View, Window }

@Stable
class Shimmer internal constructor(
    internal val progress: State<Float>,
    internal val bounds: ShimmerBounds,
    internal val windowWidthPx: Float,
)

@Composable
fun rememberShimmer(shimmerBounds: ShimmerBounds = ShimmerBounds.View): Shimmer {
    val transition = rememberInfiniteTransition(label = "shimmer")
    val progress = transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 800, delayMillis = 1200, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "shimmerProgress",
    )
    val windowWidthPx = LocalWindowInfo.current.containerSize.width.toFloat().coerceAtLeast(1f)
    return remember(progress, shimmerBounds, windowWidthPx) {
        Shimmer(progress = progress, bounds = shimmerBounds, windowWidthPx = windowWidthPx)
    }
}

private val ShimmerAlphaColors = listOf(
    Color.White.copy(alpha = 0.25f),
    Color.White.copy(alpha = 1.0f),
    Color.White.copy(alpha = 0.25f),
)

/**
 * Applies an animated alpha shimmer sweep over the drawn content using DstIn compositing,
 * matching the group-shimmer contract for both standalone placeholders and skeleton containers.
 */
fun Modifier.shimmer(customShimmer: Shimmer? = null): Modifier = composed {
    val shimmer = customShimmer ?: rememberShimmer(ShimmerBounds.View)
    var offsetXInWindow by remember { mutableFloatStateOf(0f) }

    this
        .then(
            if (shimmer.bounds == ShimmerBounds.Window) {
                Modifier.onGloballyPositioned { coords ->
                    offsetXInWindow = coords.positionInWindow().x
                }
            } else {
                Modifier
            }
        )
        .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
        .drawWithContent {
            drawContent()
            val bandWidth = 400.dp.toPx()
            val span = if (shimmer.bounds == ShimmerBounds.Window) shimmer.windowWidthPx else size.width
            val baseX = if (shimmer.bounds == ShimmerBounds.Window) -offsetXInWindow else 0f
            val startX = baseX - bandWidth + (span + bandWidth * 2f) * shimmer.progress.value
            val slant = size.height * 0.27f
            drawRect(
                brush = Brush.linearGradient(
                    colors = ShimmerAlphaColors,
                    start = Offset(startX, 0f),
                    end = Offset(startX + bandWidth, slant),
                ),
                blendMode = BlendMode.DstIn,
            )
        }
}

/**
 * Solid placeholder block for skeleton layouts. Carries no animation of its own: wrap a group
 * in `Modifier.shimmer(rememberShimmer(...))` so the sweep animates across all of them
 * coherently rather than each block animating on its own.
 */
@Composable
fun ShimmerBox(
    modifier: Modifier = Modifier,
    shape: Shape = MaterialTheme.shapes.small,
) {
    Box(
        modifier = modifier
            .clip(shape)
            .background(MaterialTheme.colorScheme.outlineVariant),
    )
}

/** Circular counterpart of ShimmerBox, for avatar/badge placeholders; same group-shimmer contract. */
@Composable
fun ShimmerCircle(
    size: Dp,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.outlineVariant),
    )
}
