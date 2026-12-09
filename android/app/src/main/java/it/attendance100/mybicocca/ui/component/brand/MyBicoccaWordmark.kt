package it.attendance100.mybicocca.ui.component.brand

import androidx.compose.animation.BoundsTransform
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionScope.ResizeMode
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp
import androidx.navigation3.ui.LocalNavAnimatedContentScope
import it.attendance100.mybicocca.ui.navigation.transitions.LocalRootSharedTransitionScope
import android.graphics.Canvas as AndroidCanvas
import android.graphics.Matrix as AndroidMatrix
import android.graphics.Paint as AndroidPaint
import android.graphics.Path as AndroidPath
import androidx.compose.ui.graphics.vector.PathParser as ComposePathParser
import androidx.core.graphics.PathParser as AndroidPathParser

/** One key for every wordmark host, so any pair of them can hand the mark off as a shared element. */
private const val WordmarkSharedKey = "mybicocca-wordmark"

// Tight glyph bounds from res/drawable/logo_onlytext.xml (viewport 41.43 x 16.57).
private const val WORDMARK_MIN_X = 7.26f
private const val WORDMARK_MIN_Y = 6.38f
private const val WORDMARK_GLYPH_W = 26.91f
private const val WORDMARK_GLYPH_H = 5.18f

/** Exact width-to-height ratio of the geometric MyBicocca wordmark glyphs. */
internal const val MYBICOCCA_WORDMARK_ASPECT: Float = WORDMARK_GLYPH_W / WORDMARK_GLYPH_H

/** Scale factor mapping Compose [fontSize] to the wordmark's visual height. */
internal const val MYBICOCCA_WORDMARK_HEIGHT_FACTOR: Float = 0.96f

private val MY_PATH_DATA = listOf(
    "M12.4,11.01c-0.05,0.16 -0.12,0.27 -0.19,0.35 -0.15,0.16 -0.35,0.2 -0.56,0.2h-0.22v-0.51h0.14c0.23,0 0.31,-0.07 0.39,-0.3l0.15,-0.43 -0.95,-2.66h0.58l0.65,1.97 0.63,-1.97h0.58s-1.19,3.35 -1.19,3.35Z",
    "M10.05,10.45v-2.62l-0.88,1.91h-0.43l-0.9,-1.91v2.62h-0.58v-3.92h0.58l1.11,2.44 1.09,-2.44h0.58v3.92s-0.58,0 -0.58,0Z",
)

private val BICOCCA_PATH_DATA = listOf(
    "M33.48,10.45l-0.06,-0.31c-0.18,0.21 -0.45,0.36 -0.86,0.36 -0.73,0 -1.27,-0.61 -1.27,-1.43s0.54,-1.42 1.27,-1.42c0.41,0 0.68,0.14 0.86,0.36l0.06,-0.31h0.69v2.73h-0.68ZM33.41,9.08c0,-0.41 -0.28,-0.71 -0.68,-0.71s-0.68,0.31 -0.68,0.71 0.27,0.73 0.68,0.73 0.68,-0.32 0.68,-0.73Z",
    "M31.01,9.37c-0.12,0.68 -0.67,1.14 -1.36,1.14 -0.82,0 -1.42,-0.6 -1.42,-1.42s0.59,-1.42 1.42,-1.42c0.66,0 1.25,0.43 1.35,1.1h-0.75c-0.1,-0.25 -0.32,-0.41 -0.59,-0.41 -0.38,0 -0.67,0.31 -0.67,0.72s0.29,0.72 0.67,0.72c0.28,0 0.5,-0.16 0.6,-0.43h0.76Z",
    "M27.95,9.37c-0.12,0.68 -0.67,1.14 -1.36,1.14 -0.82,0 -1.42,-0.6 -1.42,-1.42s0.59,-1.42 1.42,-1.42c0.66,0 1.25,0.43 1.35,1.1h-0.75c-0.1,-0.25 -0.32,-0.41 -0.59,-0.41 -0.38,0 -0.67,0.31 -0.67,0.72s0.29,0.72 0.67,0.72c0.28,0 0.5,-0.16 0.6,-0.43h0.76Z",
    "M23.43,7.67c0.84,0 1.43,0.6 1.43,1.42s-0.6,1.42 -1.43,1.42 -1.44,-0.6 -1.44,-1.42 0.6,-1.42 1.44,-1.42ZM24.1,9.09c0,-0.42 -0.28,-0.71 -0.67,-0.71s-0.68,0.31 -0.68,0.71 0.28,0.71 0.68,0.71 0.67,-0.31 0.67,-0.71Z",
    "M21.71,9.37c-0.12,0.68 -0.67,1.14 -1.36,1.14 -0.82,0 -1.42,-0.6 -1.42,-1.42s0.59,-1.42 1.42,-1.42c0.66,0 1.25,0.43 1.35,1.1h-0.75c-0.1,-0.25 -0.32,-0.41 -0.59,-0.41 -0.38,0 -0.67,0.31 -0.67,0.72s0.29,0.72 0.67,0.72c0.28,0 0.5,-0.16 0.6,-0.43h0.76Z",
    "M17.57,6.85c0,-0.26 0.2,-0.47 0.46,-0.47s0.46,0.2 0.46,0.47 -0.2,0.47 -0.46,0.47 -0.46,-0.19 -0.46,-0.47ZM17.63,10.45v-2.73h0.79v2.73h-0.79Z",
    "M14.03,10.45v-3.86h1.73c0.68,0 1.16,0.43 1.16,1.07 0,0.32 -0.12,0.59 -0.43,0.8 0.43,0.16 0.63,0.51 0.63,0.92 0,0.63 -0.46,1.07 -1.16,1.07h-1.93ZM14.85,8.18h0.8c0.29,0 0.46,-0.19 0.46,-0.45 0,-0.28 -0.21,-0.45 -0.49,-0.45h-0.77s0,0.9 0,0.9ZM14.85,9.77h0.94c0.29,0 0.47,-0.2 0.47,-0.46 0,-0.28 -0.18,-0.49 -0.47,-0.49h-0.94s0,0.95 0,0.95Z",
)

private val ComposeMyPaths: List<Path> by lazy {
    MY_PATH_DATA.map { ComposePathParser().parsePathString(it).toPath() }
}
private val ComposeBicoccaPaths: List<Path> by lazy {
    BICOCCA_PATH_DATA.map { ComposePathParser().parsePathString(it).toPath() }
}

private val AndroidMyPaths: List<AndroidPath> by lazy {
    MY_PATH_DATA.map { AndroidPathParser.createPathFromPathData(it) }
}
private val AndroidBicoccaPaths: List<AndroidPath> by lazy {
    BICOCCA_PATH_DATA.map { AndroidPathParser.createPathFromPathData(it) }
}

/**
 * Draws the exact same geometric MyBicocca wordmark onto an Android [AndroidCanvas] (used by the
 * 3D Filament phone screen texture so the Complete -> App handoff crossfades identical vectors).
 */
internal fun drawMyBicoccaWordmarkOnCanvas(
    canvas: AndroidCanvas,
    centerX: Float,
    centerY: Float,
    widthPx: Float,
    myColor: Int,
    bicoccaColor: Int,
    verticalAspectScale: Float = 1f,
) {
    val scale = widthPx / WORDMARK_GLYPH_W
    val heightPx = WORDMARK_GLYPH_H * scale
    val paint = AndroidPaint(AndroidPaint.ANTI_ALIAS_FLAG).apply {
        style = AndroidPaint.Style.FILL
    }
    val matrix = AndroidMatrix().apply {
        setTranslate(-WORDMARK_MIN_X, -WORDMARK_MIN_Y)
        postScale(scale, scale)
    }

    canvas.save()
    canvas.translate(centerX, centerY)
    canvas.scale(1f, verticalAspectScale)
    canvas.translate(-widthPx * 0.5f, -heightPx * 0.5f)
    canvas.concat(matrix)

    paint.color = myColor
    for (p in AndroidMyPaths) canvas.drawPath(p, paint)
    paint.color = bicoccaColor
    for (p in AndroidBicoccaPaths) canvas.drawPath(p, paint)
    canvas.restore()
}

/**
 * Fixed-duration bounds animation for the wordmark flight: a default spring can settle before a
 * heavy destination (MainShell) has laid out its app-bar target, making the morph read as a
 * snap, whereas a fixed tween runs the morph the full way once the target resolves.
 */
private val WordmarkBoundsTransform = BoundsTransform { _, _ ->
    tween(durationMillis = 620, easing = FastOutSlowInEasing)
}

/**
 * The two-colour geometric "My"+"Bicocca" brand wordmark (from `logo_onlytext.xml`), tinted with
 * `onSurface` for "My" and the active theme's `primary` accent for "Bicocca", shared by the
 * onboarding, the login header, and the app bar.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun MyBicoccaWordmark(
    modifier: Modifier = Modifier,
    fontSize: TextUnit = 21.sp,
    @Suppress("UNUSED_PARAMETER")
    fontWeight: FontWeight = FontWeight.SemiBold,
    sharedElement: Boolean = false,
) {
    val scheme = MaterialTheme.colorScheme
    val density = LocalDensity.current
    val sharedScope = LocalRootSharedTransitionScope.current
    val avScope = if (sharedElement && sharedScope != null) LocalNavAnimatedContentScope.current else null

    val heightDp = with(density) { (fontSize.toPx() * MYBICOCCA_WORDMARK_HEIGHT_FACTOR).toDp() }
    val widthDp = heightDp * MYBICOCCA_WORDMARK_ASPECT
    val myColor: Color = scheme.onSurface
    val bicoccaColor: Color = scheme.primary
    val myPaths = remember { ComposeMyPaths }
    val bicoccaPaths = remember { ComposeBicoccaPaths }

    val sharedModifier = if (sharedScope != null && avScope != null) {
        with(sharedScope) {
            Modifier.sharedBounds(
                sharedContentState = rememberSharedContentState(WordmarkSharedKey),
                animatedVisibilityScope = avScope,
                boundsTransform = WordmarkBoundsTransform,
                resizeMode = ResizeMode.scaleToBounds(contentScale = ContentScale.Fit),
            )
        }
    } else {
        Modifier
    }

    Canvas(
        modifier = modifier
            .then(sharedModifier)
            .size(width = widthDp, height = heightDp)
            .semantics { contentDescription = "MyBicocca" },
    ) {
        val sx = size.width / WORDMARK_GLYPH_W
        val sy = size.height / WORDMARK_GLYPH_H
        withTransform({
            scale(scaleX = sx, scaleY = sy, pivot = androidx.compose.ui.geometry.Offset.Zero)
            translate(left = -WORDMARK_MIN_X, top = -WORDMARK_MIN_Y)
        }) {
            for (p in myPaths) drawPath(path = p, color = myColor)
            for (p in bicoccaPaths) drawPath(path = p, color = bicoccaColor)
        }
    }
}
