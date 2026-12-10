package it.attendance100.mybicocca.ui.component.brand

import android.graphics.drawable.Drawable
import androidx.annotation.DrawableRes
import androidx.appcompat.content.res.AppCompatResources
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext

/**
 * Like `painterResource`, but for any drawable, including the `<layer-list>`s that
 * `painterResource` rejects. Use it only for those: vectors and bitmaps load better through
 * `painterResource`.
 */
@Composable
fun anyPainterResource(@DrawableRes id: Int): Painter {
    val context = LocalContext.current
    val configuration = LocalConfiguration.current
    return remember(id, context, configuration) {
        ScaledDrawablePainter(checkNotNull(AppCompatResources.getDrawable(context, id)).mutate())
    }
}

/**
 * Lays the drawable out at its intrinsic size and scales the canvas to the target instead of
 * resizing its bounds, so dp insets inside a layer-list keep their proportions. Vectors still
 * render sharp, as they size their cache from the canvas scale.
 */
private class ScaledDrawablePainter(private val drawable: Drawable) : Painter() {
    private val width = drawable.intrinsicWidth.coerceAtLeast(1)
    private val height = drawable.intrinsicHeight.coerceAtLeast(1)

    override val intrinsicSize = Size(width.toFloat(), height.toFloat())

    override fun DrawScope.onDraw() {
        drawable.setBounds(0, 0, width, height)
        drawIntoCanvas { canvas ->
            canvas.save()
            canvas.scale(size.width / width, size.height / height)
            drawable.draw(canvas.nativeCanvas)
            canvas.restore()
        }
    }
}
