package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import android.graphics.Matrix
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R

/** The water dispenser in its 3/4 pose: a tall hero for the sign-in and the home cards. */
@Composable
internal fun CoffeecAppDispenserArt(modifier: Modifier = Modifier) {
    Image(
        painter = painterResource(R.drawable.coffeecapp_dispenser),
        contentDescription = null,
        modifier = modifier.aspectRatio(DISPENSER_ASPECT),
    )
}

/** A vending machine's QR sticker, the "Use a dispenser" card's object. */
@Composable
internal fun CoffeecAppQrStickerArt(modifier: Modifier = Modifier) {
    Image(
        painter = painterResource(R.drawable.coffeecapp_qr_sticker),
        contentDescription = null,
        modifier = modifier.aspectRatio(FOB_ASPECT),
    )
}

/**
 * The CoffeecApp key fob with the app logo on its blank face. The logo follows the face's
 * perspective: its mark's box is mapped onto the face's four corners, so a new logo only has to
 * change `logo_text`.
 */
@Composable
internal fun CoffeecAppFobArt(modifier: Modifier = Modifier) {
    val fob = painterResource(R.drawable.coffeecapp_fob)
    val logo = painterResource(R.drawable.logo_text)
    Canvas(modifier = modifier.aspectRatio(FOB_ASPECT)) {
        with(fob) { draw(size) }
        val unit = size.width / FOB_VIEWPORT_WIDTH
        // logo_text draws on a 108-unit launcher canvas; LOGO_MARK is its mark's box inside it.
        val logoSize = size.width
        val scale = logoSize / LOGO_VIEWPORT
        val source = floatArrayOf(
            LOGO_MARK[0] * scale, LOGO_MARK[1] * scale,
            LOGO_MARK[2] * scale, LOGO_MARK[1] * scale,
            LOGO_MARK[2] * scale, LOGO_MARK[3] * scale,
            LOGO_MARK[0] * scale, LOGO_MARK[3] * scale,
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

private const val DISPENSER_ASPECT = 240f / 360f
private const val FOB_VIEWPORT_WIDTH = 200f
private const val FOB_ASPECT = 200f / 240f
private const val LOGO_VIEWPORT = 108f

/** The logo mark's box (left, top, right, bottom) in logo_text's 108-unit canvas. */
private val LOGO_MARK = floatArrayOf(31f, 26f, 76.5f, 84.1f)

/**
 * Where the mark goes on the fob's blank face, in its 200 x 240 viewport: top-left, top-right,
 * bottom-right, bottom-left. It is the middle of the face's corners, in the mark's proportions.
 */
private val FOB_FACE = floatArrayOf(
    94.7f, 131.0f,
    126.7f, 146.4f,
    116.7f, 184.7f,
    79.5f, 170.1f,
)

@Preview(name = "CoffeecApp art", widthDp = 360, heightDp = 240)
@Composable
private fun CoffeecAppArtPreview() {
    CoffeecAppPreviewHost {
        Surface(color = MaterialTheme.colorScheme.surfaceContainerLow) {
            Row(modifier = Modifier.padding(12.dp)) {
                CoffeecAppDispenserArt(modifier = Modifier.height(200.dp))
                CoffeecAppFobArt(modifier = Modifier.height(96.dp))
                CoffeecAppQrStickerArt(modifier = Modifier.height(96.dp))
            }
        }
    }
}
