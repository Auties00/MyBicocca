package it.attendance100.mybicocca.ui.component.brand

import android.content.res.Configuration
import android.graphics.Matrix
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import it.attendance100.mybicocca.core.resources.R

/**
 * The CoffeecApp key fob with the app logo on its blank face. The logo follows the face's
 * perspective: its mark's box is mapped onto the face's four corners, so a new logo only has to
 * change `logo_text`.
 */
@Composable
fun CoffeecAppFobArt(modifier: Modifier = Modifier) {
    val fob = rememberPaletteVectorPainter(R.drawable.coffeecapp_fob)
    val context = LocalContext.current
    val baseConfig = LocalConfiguration.current

    val lightContext = remember(context, baseConfig) {
        val config = Configuration(baseConfig).apply {
            uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or Configuration.UI_MODE_NIGHT_NO
        }
        context.createConfigurationContext(config)
    }
    val logo = rememberPaletteVectorPainter(R.drawable.logo_text, lightContext.resources)

    Canvas(modifier = modifier.aspectRatio(FOB_ASPECT)) {
        with(fob) { draw(size) }
        val unit = size.width / FOB_VIEWPORT_WIDTH
        // logo_text draws on a 108-unit launcher canvas; LOGO_MARK is its mark's box inside it.
        val logoSize = size.width
        val scale = logoSize / LOGO_VIEWPORT
        val logoZoom = 1.25f
        val centerX = (LOGO_MARK[0] + LOGO_MARK[2]) / 2f
        val centerY = (LOGO_MARK[1] + LOGO_MARK[3]) / 2f - 5
        val halfW = (LOGO_MARK[2] - LOGO_MARK[0]) / (2f * logoZoom)
        val halfH = (LOGO_MARK[3] - LOGO_MARK[1]) / (2f * logoZoom)

        val left = (centerX - halfW) * scale
        val top = (centerY - halfH) * scale
        val right = (centerX + halfW) * scale
        val bottom = (centerY + halfH) * scale

        val source = floatArrayOf(
            left, top,
            right, top,
            right, bottom,
            left, bottom,
        )
        val target = FloatArray(8) { FOB_FACE[it] * unit }
        val matrix = Matrix().apply { setPolyToPoly(source, 0, target, 0, 4) }
        drawIntoCanvas { canvas ->
            canvas.save()
            canvas.nativeCanvas.concat(matrix)
            with(logo) { draw(Size(logoSize, logoSize)) }
            canvas.restore()
        }
    }
}

private const val FOB_VIEWPORT_WIDTH = 200f
private const val FOB_ASPECT = 200f / 240f
private const val LOGO_VIEWPORT = 108f

/** The logo mark's box (left, top, right, bottom) in logo_text's 108-unit canvas. */
private val LOGO_MARK = floatArrayOf(31f, 29f, 76.5f, 84.1f)

/**
 * Where the mark goes on the fob's blank face, in its 200 x 240 viewport: top-left, top-right,
 * bottom-right, bottom-left. It is the middle of the face's corners, in the mark's proportions.
 */
private val FOB_FACE = floatArrayOf(
    93.7f, 131.0f,
    127.7f, 147.4f,
    116.7f, 186.7f,
    79.5f, 170.1f,
)
