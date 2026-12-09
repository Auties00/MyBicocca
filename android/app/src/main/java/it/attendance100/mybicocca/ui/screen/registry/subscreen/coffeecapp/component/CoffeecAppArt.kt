package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.runtime.compositionLocalOf
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.AnimatedVisibilityScope
import android.content.res.Configuration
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
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.vectorResource
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalInspectionMode
import it.attendance100.mybicocca.ui.component.brand.rememberPaletteVectorPainter
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalAppTheme
import androidx.compose.runtime.CompositionLocalProvider

/** The water dispenser in its 3/4 pose: a tall hero for the sign-in and the home cards. */
@Composable
internal fun CoffeecAppDispenserArt(modifier: Modifier = Modifier) {
    Image(
        painter = rememberPaletteVectorPainter(R.drawable.coffeecapp_dispenser),
        contentDescription = null,
        modifier = modifier.aspectRatio(DISPENSER_ASPECT),
    )
}

/** A vending machine's QR sticker, the "Use a dispenser" card's object. */
@Composable
internal fun CoffeecAppQrStickerArt(modifier: Modifier = Modifier) {
    Image(
        painter = rememberPaletteVectorPainter(R.drawable.coffeecapp_qr_sticker),
        contentDescription = null,
        modifier = modifier.aspectRatio(FOB_ASPECT),
    )
}

/**
 * The QR sticker inside a scanner's viewfinder: four corners and a scan line gliding over it, so
 * the card reads as "scan this" without drawing a hand or a phone.
 */
@Composable
internal fun CoffeecAppQrScanArt(modifier: Modifier = Modifier) {
    val accent = MaterialTheme.colorScheme.primary
    val sweep = if (LocalInspectionMode.current) {
        0.45f
    } else {
        val transition = rememberInfiniteTransition(label = "qr-scan")
        transition.animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(tween(1_400, easing = FastOutSlowInEasing), RepeatMode.Reverse),
            label = "qr-scan-line",
        ).value
    }
    Box(modifier = modifier.aspectRatio(FOB_ASPECT)) {
        CoffeecAppQrStickerArt(modifier = Modifier.matchParentSize())
        Canvas(modifier = Modifier.matchParentSize()) {
            val left = size.width * 0.06f
            val top = size.height * 0.08f
            val right = size.width * 0.94f
            val bottom = size.height * 0.86f
            val arm = size.width * 0.17f
            val stroke = Stroke(width = 3.5.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
            listOf(
                Triple(Offset(left, top + arm), Offset(left, top), Offset(left + arm, top)),
                Triple(Offset(right - arm, top), Offset(right, top), Offset(right, top + arm)),
                Triple(Offset(right, bottom - arm), Offset(right, bottom), Offset(right - arm, bottom)),
                Triple(Offset(left + arm, bottom), Offset(left, bottom), Offset(left, bottom - arm)),
            ).forEach { (a, corner, b) ->
                drawPath(
                    Path().apply {
                        moveTo(a.x, a.y)
                        lineTo(corner.x, corner.y)
                        lineTo(b.x, b.y)
                    },
                    color = accent,
                    style = stroke,
                )
            }
            // The line trails a soft glow on the side it comes from.
            val inset = size.width * 0.12f
            val y = top + (bottom - top) * sweep
            val glow = 14.dp.toPx()
            drawRect(
                brush = Brush.verticalGradient(
                    colors = listOf(accent.copy(alpha = 0f), accent.copy(alpha = 0.28f)),
                    startY = y - glow,
                    endY = y,
                ),
                topLeft = Offset(left + inset / 2, y - glow),
                size = Size(right - left - inset, glow),
            )
            drawLine(
                color = accent,
                start = Offset(left + inset / 2, y),
                end = Offset(right - inset / 2, y),
                strokeWidth = 2.5.dp.toPx(),
                cap = StrokeCap.Round,
            )
        }
    }
}

/** The sheet's shared-transition scope and the page a fob sits on, so the fob can fly between pages. */
@OptIn(ExperimentalSharedTransitionApi::class)
internal class CoffeecAppSharedScopes(val shared: SharedTransitionScope, val page: AnimatedVisibilityScope)

internal val LocalCoffeecAppSharedScopes = compositionLocalOf<CoffeecAppSharedScopes?> { null }

/**
 * The fob as one object across the account, tag and link pages: it grows from the account tile
 * into each page's hero and back, following the back gesture. A no-op outside the sheet (previews).
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
internal fun Modifier.coffeecAppSharedFob(): Modifier {
    val scopes = LocalCoffeecAppSharedScopes.current ?: return this
    return with(scopes.shared) {
        this@coffeecAppSharedFob.sharedElement(rememberSharedContentState(FOB_SHARED_KEY), scopes.page)
    }
}

private const val FOB_SHARED_KEY = "coffeecapp-fob"

/**
 * The CoffeecApp key fob with the app logo on its blank face. The logo follows the face's
 * perspective: its mark's box is mapped onto the face's four corners, so a new logo only has to
 * change `logo_text`.
 */
@Composable
internal fun CoffeecAppFobArt(modifier: Modifier = Modifier) {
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
        val unit = (size.width) / FOB_VIEWPORT_WIDTH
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

/**
 * The fob drawn flat and upright in the palette's accent, with [symbol] on its body, for a code
 * that does not lead to a tag the user can link: unknown to CoffeecApp, or someone else's.
 */
@Composable
internal fun CoffeecAppFlatFobArt(symbol: ImageVector, modifier: Modifier = Modifier) {
    val (accent, onAccent) = coffeecAppBrandColors()
    val fob = painterResource(R.drawable.coffeecapp_fob_flat)
    val mark = rememberVectorPainter(symbol)
    Canvas(modifier = modifier.aspectRatio(FOB_ASPECT)) {
        with(fob) { draw(size, colorFilter = ColorFilter.tint(accent)) }
        val unit = size.width / FOB_VIEWPORT_WIDTH
        val markSize = FLAT_FOB_MARK_SIZE * unit
        translate(FLAT_FOB_BODY_X * unit - markSize / 2, FLAT_FOB_BODY_Y * unit - markSize / 2) {
            with(mark) { draw(Size(markSize, markSize), colorFilter = ColorFilter.tint(onAccent)) }
        }
    }
}

private const val DISPENSER_ASPECT = 240f / 360f
private const val FOB_VIEWPORT_WIDTH = 200f
private const val FOB_ASPECT = 200f / 240f
private const val LOGO_VIEWPORT = 108f

/** The flat fob's round body, where its symbol sits, and the symbol's size, in its 200 x 240 viewport. */
private const val FLAT_FOB_BODY_X = 100f
private const val FLAT_FOB_BODY_Y = 158f
private const val FLAT_FOB_MARK_SIZE = 64f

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

@Preview(name = "CoffeecApp art", widthDp = 460, heightDp = 240)
@Preview(
    name = "CoffeecApp art", widthDp = 460, heightDp = 240,
    uiMode = Configuration.UI_MODE_NIGHT_YES or Configuration.UI_MODE_TYPE_NORMAL,
    showBackground = true, backgroundColor = 0xFF2D030D
)
@Composable
private fun CoffeecAppArtPreview() {
    CoffeecAppPreviewHost {
        Surface(color = MaterialTheme.colorScheme.surfaceContainerLow) {
            Row(modifier = Modifier.padding(12.dp)) {
                CoffeecAppDispenserArt(modifier = Modifier.height(200.dp))
                CoffeecAppFobArt(modifier = Modifier.height(186.dp))
                CoffeecAppQrScanArt(modifier = Modifier.height(176.dp))
            }
        }
    }
}

/** The art follows the palette: its reds take Oceano's and Bosco's hues. */
@Preview(name = "CoffeecApp art, Oceano", widthDp = 460, heightDp = 240)
@Composable
private fun CoffeecAppArtOceanoPreview() = PalettePreview(AppTheme.Oceano, dark = false)

@Preview(name = "CoffeecApp art, Bosco, dark", widthDp = 460, heightDp = 240, uiMode = Configuration.UI_MODE_NIGHT_YES)
@Composable
private fun CoffeecAppArtBoscoPreview() = PalettePreview(AppTheme.Bosco, dark = true)

@Composable
private fun PalettePreview(palette: AppTheme, dark: Boolean) {
    BicoccaTheme(dark = dark, appTheme = palette) {
        CompositionLocalProvider(LocalAppTheme provides palette) {
            Surface(color = MaterialTheme.colorScheme.surfaceContainerLow) {
                Row(modifier = Modifier.padding(12.dp)) {
                    CoffeecAppDispenserArt(modifier = Modifier.height(200.dp))
                    CoffeecAppFobArt(modifier = Modifier.height(186.dp))
                    CoffeecAppQrScanArt(modifier = Modifier.height(176.dp))
                }
            }
        }
    }
}
