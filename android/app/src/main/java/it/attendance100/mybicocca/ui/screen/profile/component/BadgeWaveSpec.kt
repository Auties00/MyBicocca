package it.attendance100.mybicocca.ui.screen.profile.component

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.runtime.Immutable
import androidx.compose.ui.geometry.Offset
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.Locale
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random

/**
 * One convex polygon in a plane tiling, storing its centroid and interleaved `[x0, y0, x1, y1, ...]`
 * vertices so the Canvas fallback can rebuild a scaled or rotated mask path with zero allocations.
 */
class TilePolygon(
    val centerX: Float,
    val centerY: Float,
    val vertices: FloatArray,
)

/**
 * Pluggable plane-tiling generator for the badge wave mask.
 *
 * Built-in tilings supply a non-negative [agslShapeId] so API 33+ evaluates them directly in the
 * fragment shader; custom implementations leave [agslShapeId] at `-1` and automatically render
 * through the pre-allocated Canvas polygon mask on every API level.
 */
interface TileShape {
    val id: String
    val label: String
    val agslShapeId: Int get() = -1
    fun generate(width: Float, height: Float, columns: Float): List<TilePolygon>
}

enum class CrestReveal(val id: Int, val label: String) {
    ScaleFromCenter(0, "Scale from centre"),
    FlipHorizontal(1, "2.5D flip"),
    RotateAndScale(2, "Rotate + scale"),
    Fade(3, "Tile fade"),
}

enum class CrestHighlight(val id: Int, val label: String) {
    SpecularSheen(0, "Specular rim sheen"),
    IncomingFinishTint(1, "Incoming finish tint"),
    PaletteAccentTint(2, "Palette accent glow"),
    None(3, "None"),
}

sealed interface WaveOrigin {
    val label: String

    data object Chip : WaveOrigin {
        override val label: String = "EMV chip"
    }

    data object TopLeft : WaveOrigin {
        override val label: String = "Top-left corner"
    }

    data object BottomLeft : WaveOrigin {
        override val label: String = "Bottom-left corner"
    }

    data object TopRight : WaveOrigin {
        override val label: String = "Top-right corner"
    }

    data object BottomRight : WaveOrigin {
        override val label: String = "Bottom-right corner"
    }

    data object Center : WaveOrigin {
        override val label: String = "Card centre"
    }

    data object RandomPoint : WaveOrigin {
        override val label: String = "Random point"
    }

    data class Fixed(val xFraction: Float, val yFraction: Float) : WaveOrigin {
        override val label: String = "Custom (${formatFloat(xFraction)}, ${formatFloat(yFraction)})"
    }
}

sealed interface WaveFrontShape {
    val shapeTypeId: Int
    val label: String

    data object Circle : WaveFrontShape {
        override val shapeTypeId: Int = 0
        override val label: String = "Circle"
    }

    data class Ellipse(val aspectRatio: Float = 1.35f) : WaveFrontShape {
        override val shapeTypeId: Int = 1
        override val label: String = "Ellipse"
    }

    data class AngledLine(val angleDegrees: Float = 25f) : WaveFrontShape {
        override val shapeTypeId: Int = 2
        override val label: String = "Angled line"
    }

    data class Wobbly(
        val aspectRatio: Float = 1.35f,
        val amplitude: Float = 0.07f,
        val lobes: Float = 3.5f,
        val drift: Float = 1.4f,
    ) : WaveFrontShape {
        override val shapeTypeId: Int = 3
        override val label: String = "Wobbly ellipse"
    }
}

@Immutable
data class WaveStep(
    val front: WaveFrontShape,
    val weight: Float = 1f,
)

enum class WaveEasing(val label: String) {
    Decelerate("Decelerating cubic-out"),
    FastOutSlowIn("FastOutSlowIn"),
    SmoothSCurve("Smooth S-curve"),
    Accelerate("Accelerating cubic-in"),
    Linear("Linear");

    fun transform(fraction: Float): Float {
        val t = fraction.coerceIn(0f, 1f)
        return when (this) {
            Decelerate -> 1f - (1f - t).pow(2.1f)
            FastOutSlowIn -> FastOutSlowInEasing.transform(t)
            SmoothSCurve -> t * t * (3f - 2f * t)
            Accelerate -> t * t * t
            Linear -> t
        }
    }
}

enum class WaveRenderMode(val label: String) {
    Auto("Auto (AGSL 33+ / Canvas fallback)"),
    ForceCanvas("Force Canvas fallback"),
}

/**
 * Complete declarative configuration of a badge colour-wave transition.
 *
 * [steps] holds one or more wave front contours; with a single entry the wave sweeps with a fixed
 * contour, while multiple entries morph the normalized distance field smoothly from each step's
 * front shape into the next across the sweep.
 */
@Immutable
data class WaveSpec(
    val tileShape: TileShape = TileShapes.OctagonSquare488,
    val columns: Float = 16f,
    val crestReveal: CrestReveal = CrestReveal.ScaleFromCenter,
    val crestHighlight: CrestHighlight = CrestHighlight.SpecularSheen,
    val crestWidthFraction: Float = 0.18f,
    val crestHighlightIntensity: Float = 0.45f,
    val origin: WaveOrigin = WaveOrigin.Chip,
    val steps: List<WaveStep> = listOf(
        WaveStep(
            front = WaveFrontShape.Wobbly(
                aspectRatio = 1.35f,
                amplitude = 0.07f,
                lobes = 3.5f,
                drift = 1.4f,
            ),
        ),
    ),
    val durationMillis: Int = 650,
    val easing: WaveEasing = WaveEasing.Decelerate,
    val hapticsEnabled: Boolean = true,
    val renderMode: WaveRenderMode = WaveRenderMode.Auto,
) {
    companion object {
        val Default = WaveSpec()
    }
}

/** Resolves the origin in card pixel coordinates, honouring an explicit caller override first. */
internal fun WaveOrigin.resolvePx(
    width: Float,
    height: Float,
    callerOverride: Offset? = null,
    randomSeed: Int = 0,
): Offset {
    if (callerOverride != null) {
        return Offset(
            callerOverride.x.coerceIn(0f, width),
            callerOverride.y.coerceIn(0f, height),
        )
    }
    return when (this) {
        WaveOrigin.Chip -> Offset(width * 0.17f, height * 0.49f)
        WaveOrigin.TopLeft -> Offset(0f, 0f)
        WaveOrigin.BottomLeft -> Offset(0f, height)
        WaveOrigin.TopRight -> Offset(width, 0f)
        WaveOrigin.BottomRight -> Offset(width, height)
        WaveOrigin.Center -> Offset(width * 0.5f, height * 0.5f)
        WaveOrigin.RandomPoint -> {
            val rng = Random(randomSeed)
            Offset(
                width * (0.12f + rng.nextFloat() * 0.76f),
                height * (0.15f + rng.nextFloat() * 0.70f),
            )
        }
        is WaveOrigin.Fixed -> Offset(width * xFraction, height * yFraction)
    }
}

/**
 * Active morph state at a given eased [progress] in `0..1`: blends from [shapeA] to [shapeB] by
 * [morph] (`0..1`), so single-step specs simply keep `morph = 0f`.
 */
internal class ActiveWaveFront(
    var shapeA: WaveFrontShape = WaveFrontShape.Circle,
    var shapeB: WaveFrontShape = WaveFrontShape.Circle,
    var morph: Float = 0f,
) {
    fun set(a: WaveFrontShape, b: WaveFrontShape, m: Float) {
        shapeA = a
        shapeB = b
        morph = m
    }
}

internal fun updateActiveFront(
    out: ActiveWaveFront,
    centersScratch: FloatArray,
    steps: List<WaveStep>,
    progress: Float,
) {
    if (steps.isEmpty()) {
        val def = WaveFrontShape.Circle
        out.set(def, def, 0f)
        return
    }
    if (steps.size == 1) {
        out.set(steps[0].front, steps[0].front, 0f)
        return
    }
    var totalWeight = 0f
    for (i in steps.indices) {
        totalWeight += steps[i].weight.coerceAtLeast(0.01f)
    }
    var cursor = 0f
    val count = min(steps.size, centersScratch.size)
    for (i in 0 until count) {
        val span = steps[i].weight.coerceAtLeast(0.01f) / totalWeight
        centersScratch[i] = cursor + span * 0.5f
        cursor += span
    }
    val p = progress.coerceIn(0f, 1f)
    if (p <= centersScratch[0]) {
        out.set(steps[0].front, steps[0].front, 0f)
        return
    }
    if (p >= centersScratch[count - 1]) {
        val last = steps[count - 1].front
        out.set(last, last, 0f)
        return
    }
    for (i in 0 until count - 1) {
        val c0 = centersScratch[i]
        val c1 = centersScratch[i + 1]
        if (p <= c1) {
            val raw = ((p - c0) / (c1 - c0).coerceAtLeast(0.0001f)).coerceIn(0f, 1f)
            val smooth = raw * raw * (3f - 2f * raw)
            out.set(steps[i].front, steps[i + 1].front, smooth)
            return
        }
    }
    val last = steps[count - 1].front
    out.set(last, last, 0f)
}

/**
 * Normalized distance in `[0..~1]` for one [WaveFrontShape], matching the AGSL evaluation formula
 * bit-for-bit so GPU and Canvas fallback contours align identically.
 */
internal fun evaluateNormalizedFrontDistance(
    shape: WaveFrontShape,
    px: Float,
    py: Float,
    ox: Float,
    oy: Float,
    width: Float,
    height: Float,
    progress: Float,
): Float {
    val inset = min(width, height) * 0.035f
    val x0 = inset
    val y0 = inset
    val x1 = (width - inset).coerceAtLeast(x0)
    val y1 = (height - inset).coerceAtLeast(y0)
    return when (shape) {
        WaveFrontShape.Circle -> {
            val maxR = maxRectCornerDist(ox, oy, x0, y0, x1, y1, aspectX = 1f)
            hypot(px - ox, py - oy) / maxR
        }
        is WaveFrontShape.Ellipse -> {
            val invAx = 1f / shape.aspectRatio.coerceAtLeast(0.2f)
            val maxR = maxRectCornerDist(ox, oy, x0, y0, x1, y1, aspectX = invAx)
            hypot((px - ox) * invAx, py - oy) / maxR
        }
        is WaveFrontShape.AngledLine -> {
            val rad = (shape.angleDegrees * PI / 180.0).toFloat()
            val dirX = cos(rad)
            val dirY = sin(rad)
            val p0 = (x0 - ox) * dirX + (y0 - oy) * dirY
            val p1 = (x1 - ox) * dirX + (y0 - oy) * dirY
            val p2 = (x0 - ox) * dirX + (y1 - oy) * dirY
            val p3 = (x1 - ox) * dirX + (y1 - oy) * dirY
            val minProj = min(min(p0, p1), min(p2, p3))
            val maxProj = max(max(p0, p1), max(p2, p3))
            val span = (maxProj - minProj).coerceAtLeast(1f)
            (((px - ox) * dirX + (py - oy) * dirY) - minProj) / span
        }
        is WaveFrontShape.Wobbly -> {
            val invAx = 1f / shape.aspectRatio.coerceAtLeast(0.2f)
            val baseMaxR = maxRectCornerDist(ox, oy, x0, y0, x1, y1, aspectX = invAx)
            val c0 = rawWobblyDist(shape, x0, y0, ox, oy, invAx, baseMaxR, progress)
            val c1 = rawWobblyDist(shape, x1, y0, ox, oy, invAx, baseMaxR, progress)
            val c2 = rawWobblyDist(shape, x0, y1, ox, oy, invAx, baseMaxR, progress)
            val c3 = rawWobblyDist(shape, x1, y1, ox, oy, invAx, baseMaxR, progress)
            val maxCorner = max(max(c0, c1), max(c2, c3)).coerceAtLeast(0.01f)
            rawWobblyDist(shape, px, py, ox, oy, invAx, baseMaxR, progress) / maxCorner
        }
    }
}

private fun rawWobblyDist(
    shape: WaveFrontShape.Wobbly,
    px: Float,
    py: Float,
    ox: Float,
    oy: Float,
    invAx: Float,
    baseMaxR: Float,
    progress: Float,
): Float {
    val sx = (px - ox) * invAx
    val sy = py - oy
    val r = hypot(sx, sy)
    if (r < 0.001f) return 0f
    val baseNorm = r / baseMaxR
    val ux = sx / r
    val uy = sy / r
    val freq = shape.lobes * 1.5707964f
    val phase = progress * shape.drift
    // Branch-cut-free directional harmonics on the unit circle S^1.
    val n1 = sin(freq * ux + 1.1f + phase)
    val n2 = sin(freq * (-0.5f * ux + 0.8660254f * uy) - 2.7f - phase * 1.3f)
    val n3 = cos(freq * (-0.5f * ux - 0.8660254f * uy) + 4.3f + phase * 0.8f)
    val wobble = (n1 + 0.6f * n2 + 0.35f * n3) / 1.95f
    val envelope = min(1f, baseNorm * 4f)
    return (baseNorm + shape.amplitude * wobble * envelope).coerceAtLeast(0f)
}

/** Computes a single tile's `0..1` reveal progress at eased wave [progress]. */
internal fun computeTileProgress(
    activeFront: ActiveWaveFront,
    tileX: Float,
    tileY: Float,
    ox: Float,
    oy: Float,
    width: Float,
    height: Float,
    progress: Float,
    crestWidthFraction: Float,
): Float {
    if (progress <= 0f) return 0f
    if (progress >= 1f) return 1f
    val dA = evaluateNormalizedFrontDistance(activeFront.shapeA, tileX, tileY, ox, oy, width, height, progress)
    val d = if (activeFront.morph <= 0.0001f) {
        dA
    } else {
        val dB = evaluateNormalizedFrontDistance(activeFront.shapeB, tileX, tileY, ox, oy, width, height, progress)
        dA + (dB - dA) * activeFront.morph
    }
    val crestW = crestWidthFraction.coerceAtLeast(0.02f)
    val frontStart = -crestW * 0.42f
    val frontEnd = 1f + crestW * 0.32f
    val frontPos = frontStart + progress * (frontEnd - frontStart)
    val raw = ((frontPos - d + crestW * 0.5f) / crestW).coerceIn(0f, 1f)
    // Snappy ease-out per tile so tiles close seams briskly behind the crest band.
    val inv = 1f - raw
    return 1f - inv * inv * inv
}

private fun maxRectCornerDist(
    ox: Float,
    oy: Float,
    x0: Float,
    y0: Float,
    x1: Float,
    y1: Float,
    aspectX: Float,
): Float {
    val d0 = hypot((x0 - ox) * aspectX, y0 - oy)
    val d1 = hypot((x1 - ox) * aspectX, y0 - oy)
    val d2 = hypot((x0 - ox) * aspectX, y1 - oy)
    val d3 = hypot((x1 - ox) * aspectX, y1 - oy)
    return max(max(d0, d1), max(d2, d3)).coerceAtLeast(1f)
}

/** Built-in periodic plane tilings, all seam-exact and backed by both AGSL and Canvas geometry. */
object TileShapes {

    private const val SQRT3 = 1.7320508f
    private const val SQRT2 = 1.4142135f

    val Squares: TileShape = object : TileShape {
        override val id = "squares"
        override val label = "Squares (4.4.4.4)"
        override val agslShapeId = 0

        override fun generate(width: Float, height: Float, columns: Float): List<TilePolygon> {
            val pitch = width / columns.coerceAtLeast(2f)
            val cols = ceil(width / pitch).toInt() + 1
            val rows = ceil(height / pitch).toInt() + 1
            val out = ArrayList<TilePolygon>((cols + 2) * (rows + 2))
            for (r in -1..rows) {
                for (c in -1..cols) {
                    val x0 = c * pitch
                    val y0 = r * pitch
                    addIfVisible(
                        out, width, height,
                        floatArrayOf(x0, y0, x0 + pitch, y0, x0 + pitch, y0 + pitch, x0, y0 + pitch),
                    )
                }
            }
            return out
        }
    }

    val OctagonSquare488: TileShape = object : TileShape {
        override val id = "4.8.8"
        override val label = "4.8.8 Octagons + squares"
        override val agslShapeId = 1

        override fun generate(width: Float, height: Float, columns: Float): List<TilePolygon> {
            val pitch = (width / columns.coerceAtLeast(2f)) * 1.22f
            val half = pitch * 0.5f
            val d = ((SQRT2 - 1f) * 0.5f) * pitch
            val q = half - d
            val cols = ceil(width / pitch).toInt() + 2
            val rows = ceil(height / pitch).toInt() + 2
            val out = ArrayList<TilePolygon>((cols + 3) * (rows + 3) * 2)
            for (r in -1..rows) {
                for (c in -1..cols) {
                    val ox = c * pitch
                    val oy = r * pitch
                    addIfVisible(
                        out, width, height,
                        floatArrayOf(
                            ox + half, oy - d,
                            ox + half, oy + d,
                            ox + d, oy + half,
                            ox - d, oy + half,
                            ox - half, oy + d,
                            ox - half, oy - d,
                            ox - d, oy - half,
                            ox + d, oy - half,
                        ),
                    )
                    val sx = ox + half
                    val sy = oy + half
                    addIfVisible(
                        out, width, height,
                        floatArrayOf(sx, sy - q, sx + q, sy, sx, sy + q, sx - q, sy),
                    )
                }
            }
            return out
        }
    }

    val Hexagons: TileShape = object : TileShape {
        override val id = "hexagons"
        override val label = "Hexagons (6.6.6)"
        override val agslShapeId = 2

        override fun generate(width: Float, height: Float, columns: Float): List<TilePolygon> {
            val pitch = width / columns.coerceAtLeast(2f)
            val radius = pitch / SQRT3
            val dy = 1.5f * radius
            val cols = ceil(width / pitch).toInt() + 2
            val rows = ceil(height / dy).toInt() + 2
            val out = ArrayList<TilePolygon>((cols + 4) * (rows + 4))
            for (r in -2..rows) {
                val shift = if ((r and 1) != 0) 0.5f else 0f
                for (c in -2..cols) {
                    val cx = (c + shift) * pitch
                    val cy = r * dy
                    val verts = FloatArray(12)
                    for (k in 0 until 6) {
                        val angle = ((-90.0 + k * 60.0) * PI / 180.0).toFloat()
                        verts[k * 2] = cx + radius * cos(angle)
                        verts[k * 2 + 1] = cy + radius * sin(angle)
                    }
                    addIfVisible(out, width, height, verts)
                }
            }
            return out
        }
    }

    val Triangles: TileShape = object : TileShape {
        override val id = "triangles"
        override val label = "Triangles (3.3.3.3.3.3)"
        override val agslShapeId = 3

        override fun generate(width: Float, height: Float, columns: Float): List<TilePolygon> {
            val side = (width / columns.coerceAtLeast(2f)) * 1.15f
            val th = side * SQRT3 * 0.5f
            val rows = ceil(height / th).toInt() + 2
            val cols = ceil(width / side).toInt() + 3
            val out = ArrayList<TilePolygon>((rows + 4) * (cols + 5) * 2)
            for (r in -2..rows) {
                val rMod = r - 2 * floor(r * 0.5f).toInt()
                for (c in -2..cols) {
                    val cx0 = (c + 0.5f + rMod * 0.5f) * side
                    val yTop = r * th
                    val yBot = (r + 1) * th
                    // Upward triangle
                    addIfVisible(
                        out, width, height,
                        floatArrayOf(cx0, yTop, cx0 + side * 0.5f, yBot, cx0 - side * 0.5f, yBot),
                    )
                    // Adjacent downward triangle to the right
                    addIfVisible(
                        out, width, height,
                        floatArrayOf(cx0, yTop, cx0 + side, yTop, cx0 + side * 0.5f, yBot),
                    )
                }
            }
            return out
        }
    }

    val Trihexagonal3636: TileShape = object : TileShape {
        override val id = "3.6.3.6"
        override val label = "3.6.3.6 Trihexagonal"
        override val agslShapeId = 4

        override fun generate(width: Float, height: Float, columns: Float): List<TilePolygon> {
            val s = (width / columns.coerceAtLeast(2f)) * 0.72f
            val e1x = 2f * s
            val e2x = s
            val e2y = SQRT3 * s
            val jMax = ceil(height / e2y).toInt() + 2
            val iMax = ceil(width / e1x).toInt() + jMax + 2
            val out = ArrayList<TilePolygon>()
            for (j in -2..jMax) {
                for (i in -jMax - 1..iMax) {
                    val lx = i * e1x + j * e2x
                    val ly = j * e2y
                    val hex = FloatArray(12)
                    for (k in 0 until 6) {
                        val a = (k * 60.0 * PI / 180.0).toFloat()
                        hex[k * 2] = lx + s * cos(a)
                        hex[k * 2 + 1] = ly + s * sin(a)
                    }
                    addIfVisible(out, width, height, hex)
                    addIfVisible(
                        out, width, height,
                        floatArrayOf(
                            lx + s, ly,
                            lx + 1.5f * s, ly + 0.5f * SQRT3 * s,
                            lx + 0.5f * s, ly + 0.5f * SQRT3 * s,
                        ),
                    )
                    addIfVisible(
                        out, width, height,
                        floatArrayOf(
                            lx + 1.5f * s, ly + 0.5f * SQRT3 * s,
                            lx + 2.5f * s, ly + 0.5f * SQRT3 * s,
                            lx + 2f * s, ly + SQRT3 * s,
                        ),
                    )
                }
            }
            return out
        }
    }

    val Rhombitrihexagonal3464: TileShape = object : TileShape {
        override val id = "3.4.6.4"
        override val label = "3.4.6.4 Rhombitrihexagonal"
        override val agslShapeId = 5

        override fun generate(width: Float, height: Float, columns: Float): List<TilePolygon> {
            val s = (width / columns.coerceAtLeast(2f)) * 0.62f
            val ap = 0.5f * SQRT3 * s
            val step = (SQRT3 + 1f) * s
            val e1x = step
            val e2x = 0.5f * step
            val e2y = 0.5f * SQRT3 * step
            val jMax = ceil(height / e2y).toInt() + 2
            val iMax = ceil(width / e1x).toInt() + jMax + 2
            val out = ArrayList<TilePolygon>()
            for (j in -2..jMax) {
                for (i in -jMax - 1..iMax) {
                    val lx = i * e1x + j * e2x
                    val ly = j * e2y
                    val vx = FloatArray(6)
                    val vy = FloatArray(6)
                    val hex = FloatArray(12)
                    for (k in 0 until 6) {
                        val a = ((-90.0 + k * 60.0) * PI / 180.0).toFloat()
                        vx[k] = lx + s * cos(a)
                        vy[k] = ly + s * sin(a)
                        hex[k * 2] = vx[k]
                        hex[k * 2 + 1] = vy[k]
                    }
                    addIfVisible(out, width, height, hex)
                    val n0x = s; val n0y = 0f
                    val n1x = 0.5f * s; val n1y = ap
                    val n2x = -0.5f * s; val n2y = ap
                    addIfVisible(
                        out, width, height,
                        floatArrayOf(
                            vx[1], vy[1], vx[1] + n0x, vy[1] + n0y,
                            vx[2] + n0x, vy[2] + n0y, vx[2], vy[2],
                        ),
                    )
                    addIfVisible(
                        out, width, height,
                        floatArrayOf(
                            vx[2], vy[2], vx[2] + n1x, vy[2] + n1y,
                            vx[3] + n1x, vy[3] + n1y, vx[3], vy[3],
                        ),
                    )
                    addIfVisible(
                        out, width, height,
                        floatArrayOf(
                            vx[3], vy[3], vx[3] + n2x, vy[3] + n2y,
                            vx[4] + n2x, vy[4] + n2y, vx[4], vy[4],
                        ),
                    )
                    addIfVisible(
                        out, width, height,
                        floatArrayOf(
                            vx[2], vy[2],
                            vx[2] + n0x, vy[2] + n0y,
                            vx[2] + n1x, vy[2] + n1y,
                        ),
                    )
                    addIfVisible(
                        out, width, height,
                        floatArrayOf(
                            vx[3], vy[3],
                            vx[3] + n1x, vy[3] + n1y,
                            vx[3] + n2x, vy[3] + n2y,
                        ),
                    )
                }
            }
            return out
        }
    }

    val TetrakisSquare: TileShape = object : TileShape {
        override val id = "tetrakis"
        override val label = "Tetrakis (Bicocca facets)"
        override val agslShapeId = 6

        override fun generate(width: Float, height: Float, columns: Float): List<TilePolygon> {
            val p = (width / columns.coerceAtLeast(2f)) * 1.45f
            val cols = ceil(width / p).toInt() + 1
            val rows = ceil(height / p).toInt() + 1
            val out = ArrayList<TilePolygon>((cols + 3) * (rows + 3) * 4)
            for (r in -1..rows) {
                for (c in -1..cols) {
                    val x0 = c * p
                    val y0 = r * p
                    val x1 = x0 + p
                    val y1 = y0 + p
                    val mx = x0 + p * 0.5f
                    val my = y0 + p * 0.5f
                    addIfVisible(out, width, height, floatArrayOf(x0, y0, x1, y0, mx, my))
                    addIfVisible(out, width, height, floatArrayOf(x1, y0, x1, y1, mx, my))
                    addIfVisible(out, width, height, floatArrayOf(x1, y1, x0, y1, mx, my))
                    addIfVisible(out, width, height, floatArrayOf(x0, y1, x0, y0, mx, my))
                }
            }
            return out
        }
    }

    val Rhombille: TileShape = object : TileShape {
        override val id = "rhombille"
        override val label = "Rhombille (60° diamonds)"
        override val agslShapeId = 7

        override fun generate(width: Float, height: Float, columns: Float): List<TilePolygon> {
            val hexW = (width / columns.coerceAtLeast(2f)) * 1.25f
            val rRad = hexW / SQRT3
            val dy = 1.5f * rRad
            val cols = ceil(width / hexW).toInt() + 2
            val rows = ceil(height / dy).toInt() + 2
            val out = ArrayList<TilePolygon>((cols + 4) * (rows + 4) * 3)
            for (r in -2..rows) {
                val shift = if ((r and 1) != 0) 0.5f else 0f
                for (c in -2..cols) {
                    val cx = (c + shift) * hexW
                    val cy = r * dy
                    val vx = FloatArray(6)
                    val vy = FloatArray(6)
                    for (k in 0 until 6) {
                        val a = ((-90.0 + k * 60.0) * PI / 180.0).toFloat()
                        vx[k] = cx + rRad * cos(a)
                        vy[k] = cy + rRad * sin(a)
                    }
                    addIfVisible(out, width, height, floatArrayOf(cx, cy, vx[0], vy[0], vx[1], vy[1], vx[2], vy[2]))
                    addIfVisible(out, width, height, floatArrayOf(cx, cy, vx[2], vy[2], vx[3], vy[3], vx[4], vy[4]))
                    addIfVisible(out, width, height, floatArrayOf(cx, cy, vx[4], vy[4], vx[5], vy[5], vx[0], vy[0]))
                }
            }
            return out
        }
    }

    val All: List<TileShape> = listOf(
        OctagonSquare488,
        Hexagons,
        TetrakisSquare,
        Rhombille,
        Trihexagonal3636,
        Rhombitrihexagonal3464,
        Squares,
        Triangles,
    )

    private fun addIfVisible(
        out: MutableList<TilePolygon>,
        width: Float,
        height: Float,
        vertices: FloatArray,
    ) {
        val count = vertices.size / 2
        var sx = 0f
        var sy = 0f
        for (i in 0 until count) {
            sx += vertices[i * 2]
            sy += vertices[i * 2 + 1]
        }
        val cx = sx / count
        val cy = sy / count
        val margin = max(width, height) * 0.18f
        if (cx < -margin || cx > width + margin || cy < -margin || cy > height + margin) return
        out.add(TilePolygon(cx, cy, vertices))
    }
}

/** Formats this [WaveSpec] as a ready-to-paste Kotlin expression for the debug tuning tool. */
fun WaveSpec.toKotlinCode(): String {
    val shapeRef = when (tileShape.id) {
        TileShapes.OctagonSquare488.id -> "TileShapes.OctagonSquare488"
        TileShapes.Hexagons.id -> "TileShapes.Hexagons"
        TileShapes.TetrakisSquare.id -> "TileShapes.TetrakisSquare"
        TileShapes.Rhombille.id -> "TileShapes.Rhombille"
        TileShapes.Trihexagonal3636.id -> "TileShapes.Trihexagonal3636"
        TileShapes.Rhombitrihexagonal3464.id -> "TileShapes.Rhombitrihexagonal3464"
        TileShapes.Squares.id -> "TileShapes.Squares"
        TileShapes.Triangles.id -> "TileShapes.Triangles"
        else -> "TileShapes.OctagonSquare488"
    }
    val originCode = when (val o = origin) {
        WaveOrigin.Chip -> "WaveOrigin.Chip"
        WaveOrigin.TopLeft -> "WaveOrigin.TopLeft"
        WaveOrigin.BottomLeft -> "WaveOrigin.BottomLeft"
        WaveOrigin.TopRight -> "WaveOrigin.TopRight"
        WaveOrigin.BottomRight -> "WaveOrigin.BottomRight"
        WaveOrigin.Center -> "WaveOrigin.Center"
        WaveOrigin.RandomPoint -> "WaveOrigin.RandomPoint"
        is WaveOrigin.Fixed -> "WaveOrigin.Fixed(${formatFloat(o.xFraction)}f, ${formatFloat(o.yFraction)}f)"
    }
    val stepsCode = steps.joinToString(",\n        ") { step ->
        val frontCode = when (val f = step.front) {
            WaveFrontShape.Circle -> "WaveFrontShape.Circle"
            is WaveFrontShape.Ellipse -> "WaveFrontShape.Ellipse(aspectRatio = ${formatFloat(f.aspectRatio)}f)"
            is WaveFrontShape.AngledLine -> "WaveFrontShape.AngledLine(angleDegrees = ${formatFloat(f.angleDegrees)}f)"
            is WaveFrontShape.Wobbly -> "WaveFrontShape.Wobbly(aspectRatio = ${formatFloat(f.aspectRatio)}f, amplitude = ${formatFloat(f.amplitude)}f, lobes = ${formatFloat(f.lobes)}f, drift = ${formatFloat(f.drift)}f)"
        }
        "WaveStep(front = $frontCode, weight = ${formatFloat(step.weight)}f)"
    }
    return """
        WaveSpec(
            tileShape = $shapeRef,
            columns = ${formatFloat(columns)}f,
            crestReveal = CrestReveal.${crestReveal.name},
            crestHighlight = CrestHighlight.${crestHighlight.name},
            crestWidthFraction = ${formatFloat(crestWidthFraction)}f,
            crestHighlightIntensity = ${formatFloat(crestHighlightIntensity)}f,
            origin = $originCode,
            steps = listOf(
                $stepsCode
            ),
            durationMillis = $durationMillis,
            easing = WaveEasing.${easing.name},
            hapticsEnabled = $hapticsEnabled,
        )
    """.trimIndent()
}

private fun formatFloat(value: Float): String = String.format(Locale.US, "%.2f", value)

/**
 * In-memory debug store allowing the debug wave tuner to live-adjust the active [WaveSpec] across
 * all badge surfaces (`ProfileScreen`, `CoffeecAppEmulationOverlay`, `Esse3Step`) and lock a wave
 * while it is in flight so rapid taps cannot interrupt an active sweep.
 */
object BadgeWaveDebugState {
    private val _specOverride = MutableStateFlow<WaveSpec?>(null)
    val specOverride: StateFlow<WaveSpec?> = _specOverride.asStateFlow()

    private val _isWaveRunning = MutableStateFlow(false)
    val isWaveRunning: StateFlow<Boolean> = _isWaveRunning.asStateFlow()

    fun updateSpec(spec: WaveSpec?) {
        _specOverride.value = spec
    }

    internal fun setWaveRunning(running: Boolean) {
        _isWaveRunning.value = running
    }
}
