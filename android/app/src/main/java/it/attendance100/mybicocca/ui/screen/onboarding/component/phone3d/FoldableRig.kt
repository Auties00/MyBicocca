package it.attendance100.mybicocca.ui.screen.onboarding.component.phone3d

import kotlin.math.exp
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.float
import kotlinx.serialization.json.floatOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

// Geometry of `foldable_rig.glb`: where each rigid part goes for a device and a fold position.
// Same maths as design/models/foldables/foldlib.py, whose output FoldableRigTest checks this against.
// glTF axes: x across the hinges, y along them, +z out of the inner screen. 1 unit = 140 mm.

/** 4x4 transform, column major as Filament's TransformManager takes it. */
internal class Mat4(val m: FloatArray) {
    // By value, so resolving the same device twice gives an equal rig and the renderer is kept.
    override fun equals(other: Any?): Boolean = other is Mat4 && m.contentEquals(other.m)

    override fun hashCode(): Int = m.contentHashCode()

    operator fun times(other: Mat4): Mat4 {
        val out = FloatArray(16)
        for (col in 0 until 4) {
            for (row in 0 until 4) {
                var sum = 0f
                for (k in 0 until 4) sum += m[k * 4 + row] * other.m[col * 4 + k]
                out[col * 4 + row] = sum
            }
        }
        return Mat4(out)
    }

    fun apply(x: Float, y: Float, z: Float): Vec3 = Vec3(
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
    )

    companion object {
        fun identity() = scale(1f, 1f, 1f)

        fun scale(x: Float, y: Float, z: Float) =
            Mat4(floatArrayOf(x, 0f, 0f, 0f, 0f, y, 0f, 0f, 0f, 0f, z, 0f, 0f, 0f, 0f, 1f))

        fun translate(x: Float, y: Float, z: Float) =
            Mat4(floatArrayOf(1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f, 0f, x, y, z, 1f))

        fun rotateY(degrees: Float): Mat4 {
            val c = cosDeg(degrees)
            val s = sinDeg(degrees)
            return Mat4(floatArrayOf(c, 0f, -s, 0f, 0f, 1f, 0f, 0f, s, 0f, c, 0f, 0f, 0f, 0f, 1f))
        }

        fun rotateZ(degrees: Float): Mat4 {
            val c = cosDeg(degrees)
            val s = sinDeg(degrees)
            return Mat4(floatArrayOf(c, s, 0f, 0f, -s, c, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f))
        }
    }
}

private fun cosDeg(degrees: Float): Float = cos(degrees * PI / 180.0).toFloat()

private fun sinDeg(degrees: Float): Float = sin(degrees * PI / 180.0).toFloat()

private fun normalized(value: Float, lo: Float, hi: Float): Float = ((value - lo) / (hi - lo)).coerceIn(0f, 1f)

/** How far a half-open device turns to face the viewer. */
private const val FLIP_HALF_YAW = 40f

/** Share of the whole unfold each of two hinges takes; any more and a TriFold's outer panels collide. */
private const val HINGE_WINDOW = 0.65f

/** Millimetres a flat spine is pushed back, behind the recessed inner screen. */
private const val SPINE_TUCK_MM = 0.5f

private const val STUB_INSET_MM = 1.2f - 0.7f

internal data class FoldHinge(val inward: Boolean, val gapMm: Float)

internal data class FoldSpine(
    val plate: Boolean,
    val protrudeMm: Float,
    val capInsetMm: Float,
    val groove: Float,
    val boxy: Float,
)

/** Rectangle on a panel's outer face, in mm from the left and top of the shut device. */
internal data class FaceRect(val left: Float, val top: Float, val width: Float, val height: Float, val radius: Float) {
    val centerX: Float get() = left + width / 2f
    val centerY: Float get() = top + height / 2f
}

internal data class FoldCover(val panel: Int, val glass: FaceRect, val screen: FaceRect)

internal data class SpinePlacement(val node: String, val transform: Mat4, val weights: Map<String, Float>)

internal data class FoldMount(val node: String, val panelNode: String, val transform: Mat4, val weights: Map<String, Float>)

internal data class FoldBounds(val min: Vec3, val max: Vec3) {
    val width: Float get() = max.x - min.x
    val height: Float get() = max.y - min.y
    val depth: Float get() = max.z - min.z
    val centre: Vec3 get() = Vec3((min.x + max.x) / 2f, (min.y + max.y) / 2f, (min.z + max.z) / 2f)
}

/** How long the shown framing takes to catch up with a sudden change of plan. */
private const val FRAMING_SMOOTHING_SECONDS = 0.06f

/**
 * Where a folding device is centred and how big it is drawn while it moves. Across the screen the centre travels
 * evenly towards the posture being opened to; height and size get there sooner, as the box round the device barely
 * changes until a panel swings past upright. A sideways fold's entrance gets there soon after the hinges start.
 */
internal class FoldFraming(centre: Vec3, fit: Float) {
    var centre = centre
        private set
    var fit = fit
        private set
    private var fromCentre = centre
    private var fromFit = fit
    private var fromProgress = 0f
    private var heading = Float.NaN

    fun snapTo(centre: Vec3, fit: Float) {
        this.centre = centre
        this.fit = fit
    }

    /** [endCentre] and [endFit] belong to [target], the posture [progress] is heading to. */
    fun step(progress: Float, target: Float, endCentre: Vec3, endFit: Float, seconds: Float) {
        if (target != heading) {
            heading = target
            fromProgress = progress
            fromCentre = centre
            fromFit = fit
        }
        val span = target - fromProgress
        val left = if (abs(span) < 0.001f) 0f else 1f - ((progress - fromProgress) / span).coerceIn(0f, 1f)
        val done = 1f - left
        val lead = 1f - left * left
        val catchUp = 1f - exp(-seconds / FRAMING_SMOOTHING_SECONDS)
        fun towards(shown: Float, from: Float, end: Float, share: Float = lead): Float =
            shown + (from + (end - from) * share - shown) * catchUp
        centre = Vec3(
            towards(centre.x, fromCentre.x, endCentre.x, done),
            towards(centre.y, fromCentre.y, endCentre.y),
            towards(centre.z, fromCentre.z, endCentre.z),
        )
        fit = towards(fit, fromFit, endFit)
    }
}
internal data class FoldGeometry(
    val flip: Boolean,
    /** The panel that stays put while the others swing off it. */
    val base: Int,
    /** Width of each panel across the hinges, mm. */
    val panels: List<Float>,
    val lengthMm: Float,
    val depthMm: Float,
    val cornerMm: Float,
    val displayCornerMm: Float,
    val bezelMm: Float,
    val edgeMm: Float,
    val hinges: List<FoldHinge>,
    /** Hinge indices in the order they open. */
    val openOrder: List<Int>,
    val closedYaw: Float,
    val spine: FoldSpine,
    val cover: FoldCover?,
    val cameraPanel: Int,
) {
    private val total = panels.sum()

    /** Panel boundaries across the hinges, mm, centred. */
    private val edges: List<Float> = List(panels.size + 1) { i -> panels.take(i).sum() - total / 2f }

    val panelNames: List<String> =
        if (panels.size == 2) listOf("Panel_PairL", "Panel_PairR") else listOf("Panel_TriL", "Panel_TriM", "Panel_TriR")

    val openWidthMm: Float get() = if (flip) lengthMm else total
    val openHeightMm: Float get() = if (flip) total else lengthMm
    val screenWidthMm: Float get() = openWidthMm - 2f * bezelMm
    val screenHeightMm: Float get() = openHeightMm - 2f * bezelMm

    private fun origin(i: Int): Float = when (i) {
        0 -> edges[1]
        panels.lastIndex -> edges[panels.lastIndex]
        else -> (edges[i] + edges[i + 1]) / 2f
    }

    private fun localStart(i: Int): Float = edges[i] - origin(i)

    private fun localEnd(i: Int): Float = edges[i + 1] - origin(i)

    /** Hinge angles (0 = shut, 180 = flat) for an overall [progress]; a second hinge starts before the first lands. */
    fun hingeAngles(progress: Float): FloatArray {
        val out = FloatArray(hinges.size)
        val window = if (hinges.size > 1) HINGE_WINDOW else 1f
        val stride = (1f - window) / (hinges.size - 1).coerceAtLeast(1)
        openOrder.forEachIndexed { k, h -> out[h] = ((progress - k * stride) / window).coerceIn(0f, 1f) * 180f }
        return out
    }

    private class HingeState(val alpha: Float, val shut: Float, val inward: Boolean, val sign: Float, val gap: Float)

    private fun state(h: Int, theta: Float): HingeState {
        val hinge = hinges[h]
        val alpha = 180f - theta
        val shut = (1f - cosDeg(alpha)) / 2f
        val sign = (if (h < base) 1f else -1f) * (if (hinge.inward) 1f else -1f)
        return HingeState(alpha, shut, hinge.inward, sign, hinge.gapMm * shut)
    }

    private fun hingeMatrix(h: Int, theta: Float): Mat4 {
        val s = state(h, theta)
        val side = if (s.inward) 1f else -1f
        val x = edges[h + 1] / RIG_UNIT_MM
        val z = side * depthMm / 2f / RIG_UNIT_MM
        return Mat4.translate(0f, 0f, side * s.gap / RIG_UNIT_MM) *
            Mat4.translate(x, 0f, z) *
            Mat4.rotateY(s.sign * s.alpha) *
            Mat4.translate(-x, 0f, -z)
    }

    private fun kinematics(angles: FloatArray): List<Mat4> {
        val out = MutableList(panels.size) { Mat4.identity() }
        for (i in base - 1 downTo 0) out[i] = out[i + 1] * hingeMatrix(i, angles[i])
        for (i in base + 1 until panels.size) out[i] = out[i - 1] * hingeMatrix(i - 1, angles[i - 1])
        return out
    }

    private fun restOffset(i: Int): Mat4 = Mat4.translate(origin(i) / RIG_UNIT_MM, 0f, 0f)

    /** Transform of every panel node at [progress]. */
    fun panelTransforms(progress: Float): List<Mat4> =
        kinematics(hingeAngles(progress)).mapIndexed { i, kin -> kin * restOffset(i) }

    fun spines(progress: Float): List<SpinePlacement> {
        val angles = hingeAngles(progress)
        val kin = kinematics(angles)
        return List(hinges.size) { h ->
            val s = state(h, angles[h])
            val near = if (h < base) h + 1 else h
            val hx = depthMm - 0.08f + s.gap / 2f
            val side = if (s.inward) 1f else -1f
            val place = kin[near] *
                Mat4.translate(edges[h + 1] / RIG_UNIT_MM, 0f, side * (depthMm / 2f + s.gap / 2f) / RIG_UNIT_MM) *
                Mat4.rotateY(s.sign * s.alpha / 2f)
            if (!s.inward) {
                // The screen running round an outward hinge: flush with the panels' screens once bent.
                val radius = (depthMm + s.gap / 2f - SPINE_TUCK_MM * (1f - s.shut)) / RIG_UNIT_MM
                SpinePlacement(
                    "Spine1_Wrap",
                    place * Mat4.scale(radius, (lengthMm - 2f * bezelMm) / RIG_UNIT_MM, radius),
                    emptyMap(),
                )
            } else {
                // Flat, it is tucked inside the body; shut, it squashes to its real overhang.
                val tucked = place * Mat4.translate(0f, 0f, -SPINE_TUCK_MM * (1f - s.shut) / RIG_UNIT_MM)
                val depth = (hx - SPINE_TUCK_MM) * (1f - s.shut) + spine.protrudeMm * s.shut
                val length = (lengthMm - 2f * spine.capInsetMm) / RIG_UNIT_MM
                if (spine.plate) {
                    SpinePlacement(
                        "Spine${h}_Plate",
                        tucked * Mat4.scale(1f, length, 1f),
                        mapOf(
                            "Spine_Wider" to normalized(hx, 3f, 9f),
                            "Spine_Deeper" to normalized(depth, 0.8f, 9f),
                            "Spine_No_Groove" to 1f - spine.groove,
                        ),
                    )
                } else {
                    SpinePlacement(
                        "Spine${h}_Round",
                        tucked * Mat4.scale(hx / RIG_UNIT_MM, length, depth / RIG_UNIT_MM),
                        mapOf("Spine_Boxy" to spine.boxy),
                    )
                }
            }
        }
    }

    /** Turns the folded shape toward the viewer; a flip is the same shape lying on its side. */
    private fun viewMatrix(progress: Float): Mat4 {
        var yaw = 0f
        // A book gets no turn of its own: it would swing the half that should stay put.
        if (flip && hinges.size == 1) {
            val s = state(0, hingeAngles(progress)[0])
            yaw = -s.sign * FLIP_HALF_YAW * sinDeg(s.alpha)
        }
        val t = (progress / 0.5f).coerceIn(0f, 1f)
        yaw += closedYaw * (1f - t * t * (3f - 2f * t))
        val upright = if (flip) Mat4.rotateZ(-90f) else Mat4.identity()
        return upright * Mat4.rotateY(yaw)
    }

    /** Box around the device as the viewer sees it at [progress], in rig units, before centring. */
    fun bounds(progress: Float): FoldBounds {
        val view = viewMatrix(progress)
        val lo = floatArrayOf(Float.MAX_VALUE, Float.MAX_VALUE, Float.MAX_VALUE)
        val hi = floatArrayOf(-Float.MAX_VALUE, -Float.MAX_VALUE, -Float.MAX_VALUE)
        panelTransforms(progress).forEachIndexed { i, panel ->
            val m = view * panel
            for (x in floatArrayOf(localStart(i), localEnd(i))) {
                for (y in floatArrayOf(-lengthMm / 2f, lengthMm / 2f)) {
                    for (z in floatArrayOf(-depthMm / 2f, depthMm / 2f)) {
                        val c = m.apply(x / RIG_UNIT_MM, y / RIG_UNIT_MM, z / RIG_UNIT_MM)
                        val v = floatArrayOf(c.x, c.y, c.z)
                        for (a in 0 until 3) {
                            lo[a] = minOf(lo[a], v[a])
                            hi[a] = maxOf(hi[a], v[a])
                        }
                    }
                }
            }
        }
        return FoldBounds(Vec3(lo[0], lo[1], lo[2]), Vec3(hi[0], hi[1], hi[2]))
    }

    /** Transform of the FoldRoot node: turned toward the viewer, with [centre] brought to the middle. */
    fun rootTransform(progress: Float, centre: Vec3 = bounds(progress).centre): Mat4 =
        Mat4.translate(-centre.x, -centre.y, -centre.z) * viewMatrix(progress)

    fun panelWeights(i: Int): Map<String, Float> {
        val need = 0.293f * cornerMm - bezelMm
        return mapOf(
            "Fold_Wider" to normalized(panels[i], 55f, 105f),
            "Fold_Taller" to normalized(lengthMm, 70f, 175f),
            "Fold_Thicker" to normalized(depthMm, 3.4f, 8.4f),
            "Fold_Corner_Rounder" to normalized(cornerMm, 3f, 14f),
            "Fold_Display_Rounder" to normalized(displayCornerMm, 0.5f, 12f),
            "Fold_Bezel" to normalized(bezelMm, 1.2f, 6f),
            "Fold_Edge_Rounder" to normalized(edgeMm, 0.3f, 2f),
            "Screen_Corner_Cut" to if (need > 0f) (2f * (need + 0.15f) / 4f).coerceIn(0f, 1f) else 0f,
        )
    }

    /** Width of a panel's outer face as seen on the shut device. */
    fun faceWidthMm(panel: Int): Float = if (flip) lengthMm else panels[panel]

    /**
     * Places a part on a panel's outer face at ([left], [top]) mm of the shut device. The part's own frame is the phone
     * rig's: +x to the viewer's left, +y up, -z out of the face.
     */
    fun backMount(panel: Int, left: Float, top: Float): Mat4 {
        val z = -depthMm / 2f / RIG_UNIT_MM
        return if (flip) {
            Mat4.translate((localEnd(panel) - top) / RIG_UNIT_MM, (-lengthMm / 2f + left) / RIG_UNIT_MM, z) *
                Mat4.rotateZ(-90f)
        } else {
            Mat4.translate((localEnd(panel) - left) / RIG_UNIT_MM, (lengthMm / 2f - top) / RIG_UNIT_MM, z)
        }
    }

    /** Cover glass and display, as mounts: the glass on its panel, the display relative to the glass. */
    fun coverMounts(): List<FoldMount> {
        val c = cover ?: return emptyList()
        val glass = FoldMount(
            node = "Cover",
            panelNode = panelNames[c.panel],
            transform = backMount(c.panel, c.glass.centerX, c.glass.centerY),
            weights = emptyMap(),
        )
        val screen = FoldMount(
            node = "Cover_Screen",
            panelNode = "Cover",
            transform = coverScreenOffset(c) * Mat4.scale(c.screen.width / 100f, c.screen.height / 100f, 1f),
            weights = emptyMap(),
        )
        return listOf(glass, screen)
    }

    private fun coverScreenOffset(c: FoldCover): Mat4 = Mat4.translate(
        (c.glass.centerX - c.screen.centerX) / RIG_UNIT_MM,
        (c.glass.centerY - c.screen.centerY) / RIG_UNIT_MM,
        -0.2f / RIG_UNIT_MM,
    )

    fun coverGlassWeights(): Map<String, Float> {
        val g = cover?.glass ?: return emptyMap()
        return mapOf(
            "Cover_Wider" to normalized(g.width, 40f, 110f),
            "Cover_Taller" to normalized(g.height, 40f, 180f),
            "Cover_Rounder" to normalized(g.radius, 1f, 18f),
        )
    }

    /** Where the middle of the cover display ends up at [progress], for the zoom into it. */
    fun coverCenter(progress: Float): Vec3? {
        val c = cover ?: return null
        val m = rootTransform(progress) * panelTransforms(progress)[c.panel] *
            backMount(c.panel, c.glass.centerX, c.glass.centerY) * coverScreenOffset(c)
        return m.apply(0f, 0f, 0f)
    }

    /** Buttons; `at` is the centre measured from the top of the open device. */
    fun buttonMounts(buttons: List<JsonObject>): List<FoldMount> {
        var side = 0
        var top = 0
        return buttons.map { button ->
            val sign = if (button["side"]!!.jsonPrimitive.content == "left") -1f else 1f
            val at = button["at"]!!.jsonPrimitive.float
            val weights = mapOf("Button_Longer" to normalized(button["len"]!!.jsonPrimitive.float, 4f, 40f))
            if (flip) {
                val u = -total / 2f + at
                val panel = (0 until panels.size).firstOrNull { u <= edges[it + 1] } ?: panels.lastIndex
                FoldMount(
                    "TopButton${top++}",
                    panelNames[panel],
                    Mat4.translate((u - origin(panel)) / RIG_UNIT_MM, sign * (lengthMm / 2f - STUB_INSET_MM) / RIG_UNIT_MM, 0f),
                    weights,
                )
            } else {
                val panel = if (sign > 0f) panels.lastIndex else 0
                val x = if (sign > 0f) localEnd(panel) - STUB_INSET_MM else localStart(panel) + STUB_INSET_MM
                FoldMount(
                    "Button${side++}",
                    panelNames[panel],
                    Mat4.translate(x / RIG_UNIT_MM, (lengthMm / 2f - at) / RIG_UNIT_MM, 0f),
                    weights,
                )
            }
        }
    }

    fun portMount(): FoldMount {
        val transform = if (flip) {
            Mat4.translate(localEnd(base) / RIG_UNIT_MM, 0f, 0f) * Mat4.rotateZ(90f)
        } else {
            Mat4.translate((localStart(base) + localEnd(base)) / 2f / RIG_UNIT_MM, -lengthMm / 2f / RIG_UNIT_MM, 0f)
        }
        return FoldMount("Port", panelNames[base], transform, emptyMap())
    }

    /** A shut device shows its cover display; an open one its inner screen. */
    fun showsCover(progress: Float): Boolean = cover != null && progress < 0.5f

    companion object {
        fun from(preset: JsonObject): FoldGeometry {
            fun JsonObject.number(key: String) = this[key]!!.jsonPrimitive.float
            fun JsonObject.number(key: String, fallback: Float) = this[key]?.jsonPrimitive?.floatOrNull ?: fallback
            fun rect(element: JsonElement): FaceRect {
                val v = element.jsonArray.map { it.jsonPrimitive.float }
                return FaceRect(v[0], v[1], v[2], v[3], v[4])
            }
            val spine = preset["spine"]!!.jsonObject
            val cover = preset["cover"] as? JsonObject
            return FoldGeometry(
                flip = preset["axis"]!!.jsonPrimitive.content == "flip",
                base = preset["base"]!!.jsonPrimitive.int,
                panels = preset["panels"]!!.jsonArray.map { it.jsonPrimitive.float },
                lengthMm = preset.number("length"),
                depthMm = preset.number("depth"),
                cornerMm = preset.number("corner"),
                displayCornerMm = preset.number("display_corner"),
                bezelMm = preset.number("bezel"),
                edgeMm = preset.number("edge"),
                hinges = preset["hinges"]!!.jsonArray.map {
                    val h = it.jsonObject
                    FoldHinge(h["fold"]!!.jsonPrimitive.content == "in", h.number("gap", 0f))
                },
                openOrder = preset["open_order"]!!.jsonArray.map { it.jsonPrimitive.int },
                closedYaw = preset.number("closed_yaw", 0f),
                spine = FoldSpine(
                    plate = spine["style"]!!.jsonPrimitive.content == "plate",
                    protrudeMm = spine.number("protrude"),
                    capInsetMm = spine.number("cap_inset", 1f),
                    groove = spine.number("groove", 1f),
                    boxy = spine.number("boxy", 0.3f),
                ),
                cover = cover?.let { FoldCover(it["panel"]!!.jsonPrimitive.int, rect(it["glass"]!!), rect(it["screen"]!!)) },
                cameraPanel = preset["camera_panel"]!!.jsonPrimitive.int,
            )
        }
    }
}
