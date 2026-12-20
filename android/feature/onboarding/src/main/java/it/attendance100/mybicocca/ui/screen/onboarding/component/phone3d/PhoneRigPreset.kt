package it.attendance100.mybicocca.ui.screen.onboarding.component.phone3d

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.graphics.RectF
import android.os.Build
import android.provider.Settings
import androidx.compose.ui.graphics.Color
import it.attendance100.mybicocca.core.version.AppBuildInfo
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.float
import kotlinx.serialization.json.floatOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.min

internal const val RIG_UNIT_MM = 140f
private const val LENS_R = 5.5f / RIG_UNIT_MM
private const val FLASH_R = 2.2f / RIG_UNIT_MM
private const val AUX_R = 3.0f / RIG_UNIT_MM
private const val CIRCLE_R = 0.14f
private const val CIRCLE_H = 1.4f / RIG_UNIT_MM
private const val CIRCLE_INNER_R = 0.12f
private const val CIRCLE_INNER_H = 0.4f / RIG_UNIT_MM
private const val RAIL_BULGE_MM = 1.4f
private const val BUTTON_HALF_MM = 1.2f
private const val BUTTON_PROUD_MM = 0.7f
private const val SIDE_BUTTONS = 6
private const val TOP_BUTTONS = 3

data class Vec3(val x: Float, val y: Float, val z: Float)

internal data class ResolvedSlot(
    val nodeName: String,
    val gltfPos: Vec3,
    val uniformScale: Float,
)

internal data class ResolvedIslandPart(
    val nodeName: String,
    val gltfPos: Vec3,
    val morphWeights: Map<String, Float>,
    val topKind: String,
)

internal data class ResolvedCirclePart(
    val nodeName: String,
    val gltfPos: Vec3,
    val uniformScale: Float,
    val topKind: String,
)

private class CameraSolution(
    val module: String,
    val originLeft: Float,
    val originTop: Float,
    val islandParts: List<ResolvedIslandPart>,
    val circleParts: List<ResolvedCirclePart>,
    val activeSlots: List<ResolvedSlot>,
    val hiddenNodes: Set<String>,
)

/** The parts of `foldable_rig.glb` a device uses and where they sit; the fold position is applied per frame. */
internal data class ResolvedFold(
    val geometry: FoldGeometry,
    val mounts: List<FoldMount>,
    val morphs: Map<String, Map<String, Float>>,
)

internal data class ResolvedPhoneRig(
    val presetId: String,
    val widthMm: Float,
    val heightMm: Float,
    val depthMm: Float,
    val chassisWeights: Map<String, Float>,
    val activeModule: String,
    val moduleRootGltfPos: Vec3,
    val islandParts: List<ResolvedIslandPart>,
    val circleParts: List<ResolvedCirclePart>,
    val activeSlots: List<ResolvedSlot>,
    val hiddenNodes: Set<String>,
    val isTablet: Boolean,
    val screenWidthMm: Float,
    val screenHeightMm: Float,
    /** Real body colour of a device with a light front; null keeps the theme's monochrome. */
    val finish: Color?,
    /** Set for a foldable, which is drawn from its own model. */
    val fold: ResolvedFold? = null,
)

/** Screen height (mm) of the large phone the hero's poses were tuned around; tablets are scaled to match it. */
private const val HERO_SCREEN_MM = 158f

/** Widest a tablet's screen may be drawn, in the same millimetres, per unit of the hero's width/height ratio. */
private const val HERO_ACROSS_MM = 180f

/** Widest a device can be and still sway like a phone. */
private const val FULL_SWAY_WIDTH_MM = 78f

/** How much of a tablet's measured bezel is drawn. */
private const val TABLET_BEZEL_SCALE = 0.65f

/** Model scale once the hero has settled, and the height in model units its camera sees (34° at distance 2.75). */
private const val HERO_SETTLED_SCALE = 1.06f * 0.85f
internal const val HERO_VIEW_UNITS = 1.6815f

/** Width and height of the settled, flat model as fractions of the hero's height; [foldProgress] is its posture. */
internal fun ResolvedPhoneRig.heroFootprint(landscape: Boolean, viewAspect: Float, foldProgress: Float): Pair<Float, Float> {
    val k = fitScale(landscape, viewAspect, foldProgress) * HERO_SETTLED_SCALE / HERO_VIEW_UNITS
    fold?.let {
        val box = it.geometry.bounds(foldProgress)
        return box.width * k to box.height * k
    }
    val sideways = isTablet && landscape
    val across = if (sideways) heightMm else widthMm
    val up = if (sideways) widthMm else heightMm
    return across / RIG_UNIT_MM * k to up / RIG_UNIT_MM * k
}

/** How much of the hero's side-to-side sway to apply: a broad device's edges travel much further for the same turn. */
internal fun ResolvedPhoneRig.swayAmount(landscape: Boolean, foldProgress: Float): Float {
    val acrossMm = fold?.let { it.geometry.bounds(foldProgress).width * RIG_UNIT_MM }
        ?: if (isTablet && landscape) heightMm else widthMm
    return (FULL_SWAY_WIDTH_MM / acrossMm).coerceIn(0.35f, 1f)
}

/** Length of the screen along the viewer's vertical axis; a tablet held sideways stands on its long edge. */
private fun ResolvedPhoneRig.uprightScreenMm(landscape: Boolean): Float =
    if (landscape) screenWidthMm else screenHeightMm

/** Extra model scale so a tablet takes up the same height in the hero as a phone does, or less in a narrow pane. */
internal fun ResolvedPhoneRig.fitScale(landscape: Boolean, viewAspect: Float, foldProgress: Float = 1f): Float {
    fold?.let {
        val box = it.geometry.bounds(foldProgress)
        // Never enlarged: a shut flip is meant to look small.
        return minOf(
            1f,
            HERO_SCREEN_MM / (box.height * RIG_UNIT_MM),
            HERO_ACROSS_MM * viewAspect / (box.width * RIG_UNIT_MM),
        )
    }
    if (!isTablet) return 1f
    val across = if (landscape) screenHeightMm else screenWidthMm
    return min(HERO_SCREEN_MM / uprightScreenMm(landscape), HERO_ACROSS_MM * viewAspect / across)
}

/** Quarter turn that lays the model on its side: port to the right, buttons on top. */
internal fun ResolvedPhoneRig.sidewaysRollDeg(landscape: Boolean): Float =
    if (isTablet && landscape) 90f else 0f

/** Height the zoom-to-full-screen handoff must fill. */
internal fun ResolvedPhoneRig.zoomScreenHeightMm(landscape: Boolean, foldProgress: Float = 1f): Float {
    fold?.let {
        val geometry = it.geometry
        val cover = geometry.cover
        return if (cover != null && geometry.showsCover(foldProgress)) cover.screen.height else screenHeightMm
    }
    return if (isTablet) uprightScreenMm(landscape) else heightMm - 4.0f
}

/** Pixel size of the screen drawing, upright as the viewer sees it. */
internal fun ResolvedPhoneRig.screenCanvasSize(landscape: Boolean): Pair<Int, Int> {
    fold?.let {
        val width = if (it.geometry.flip) 512 else 900
        return width to (width * screenHeightMm / screenWidthMm).toInt()
    }
    if (!isTablet) return 512 to 1024
    val short = 768
    val long = (short * screenHeightMm / screenWidthMm).toInt()
    return if (landscape) long to short else short to long
}

/** Moves a shape laid out for the 512x1024 phone drawing onto a canvas of another shape, keeping it round. */
internal fun placeOnCanvas(design: RectF, width: Int, height: Int): RectF {
    val k = min(width, height) / 512f
    val cx = design.centerX() * width / 512f
    val cy = design.centerY() * height / 1024f
    val halfW = design.width() * k / 2f
    val halfH = design.height() * k / 2f
    return RectF(cx - halfW, cy - halfH, cx + halfW, cy + halfH)
}

/** Pixel size of a foldable's cover drawing; only meaningful when it has a cover. */
internal fun ResolvedPhoneRig.coverCanvasSize(): Pair<Int, Int> {
    val screen = fold?.geometry?.cover?.screen ?: return 512 to 512
    return 512 to (512 * screen.height / screen.width).toInt()
}

/** A sideways tablet's model is turned a quarter, so its drawing is turned back before upload. */
internal fun turnClockwise(bitmap: Bitmap): Bitmap =
    Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, Matrix().apply { postRotate(90f) }, true)

/** A flip's inner screen is the book one standing on end, so its drawing is turned the other way. */
internal fun turnCounterClockwise(bitmap: Bitmap): Bitmap =
    Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, Matrix().apply { postRotate(-90f) }, true)

/** Name of the device, as the preset match strings see it. */
private fun deviceName(): String =
    "${Build.BRAND.orEmpty()} ${Build.MANUFACTURER.orEmpty()} ${Build.MODEL.orEmpty()} ${Build.DEVICE.orEmpty()}".lowercase()

/**
 * Debug builds can be told to be a given foldable, since emulators are all one model:
 * `adb shell settings put global mybicocca_fold_preset galaxy_z_flip7`.
 */
private fun forcedFoldPreset(context: Context): String? =
    if (!AppBuildInfo.isDebug) {
        null
    } else {
        Settings.Global.getString(context.contentResolver, "mybicocca_fold_preset")?.takeIf { it.isNotBlank() }
    }

internal fun hasFoldableModel(context: Context): Boolean =
    context.packageManager.hasSystemFeature("android.hardware.sensor.hinge_angle") || forcedFoldPreset(context) != null

/** A slab tablet; unfolded foldables report as wide too but have a model of their own. */
internal fun hasTabletModel(context: Context): Boolean =
    context.resources.configuration.smallestScreenWidthDp >= 600 && !hasFoldableModel(context)

internal object PhoneRigPresetCatalog {
    private val json = Json { ignoreUnknownKeys = true }
    private val cachedPresets = ConcurrentHashMap<String, List<JsonObject>>()

    fun resolveForCurrentDevice(
        context: Context,
        realScreenAspect: Float?,
    ): ResolvedPhoneRig {
        if (hasFoldableModel(context)) return resolveFoldable(context)
        val tablet = hasTabletModel(context)
        val presets = loadPresets(context, if (tablet) "models/tablet_presets.json" else "models/phone_presets.json")
        val matched = (if (tablet) matchTabletPreset(presets) else matchDevicePreset(presets))
            ?: presets.firstOrNull()
        requireNotNull(matched) { "No device presets found in assets/models" }
        return resolvePreset(matched, realScreenAspect, tablet)
    }

    private fun loadPresets(context: Context, asset: String): List<JsonObject> =
        cachedPresets.getOrPut(asset) {
            val text = context.assets.open(asset).bufferedReader().use { it.readText() }
            json.parseToJsonElement(text).jsonArray.map { it.jsonObject }
        }

    /** The longest model string a preset claims wins; family and brand fallbacks are only tried after every model. */
    private fun matchFoldPreset(context: Context, presets: List<JsonObject>): JsonObject {
        val byId = presets.associateBy { it["id"]!!.jsonPrimitive.content }
        forcedFoldPreset(context)?.let { byId[it] }?.let { return it }
        val name = deviceName()
        fun best(key: String): JsonObject? = presets
            .mapNotNull { preset ->
                val longest = preset[key]!!.jsonArray
                    .map { it.jsonPrimitive.content }
                    .filter { it in name }
                    .maxOfOrNull { it.length }
                longest?.let { preset to it }
            }
            .maxByOrNull { it.second }
            ?.first
        return best("match") ?: best("fallback")
            ?: byId.getValue(if ("flip" in name) "generic_flip" else "generic_book")
    }

    private fun resolveFoldable(context: Context): ResolvedPhoneRig {
        val preset = matchFoldPreset(context, loadPresets(context, "models/foldable_presets.json"))
        val geometry = FoldGeometry.from(preset)
        val camera = solveCamera(preset["camera"]!!.jsonObject, geometry.faceWidthMm(geometry.cameraPanel))
        val cameraMount = FoldMount(
            node = camera.module,
            panelNode = geometry.panelNames[geometry.cameraPanel],
            transform = geometry.backMount(geometry.cameraPanel, camera.originLeft, camera.originTop),
            weights = emptyMap(),
        )
        val buttons = geometry.buttonMounts(preset["buttons"]!!.jsonArray.map { it.jsonObject })
        val mounts = listOf(cameraMount) + geometry.coverMounts() + buttons + geometry.portMount()

        val morphs = mutableMapOf<String, Map<String, Float>>()
        geometry.panelNames.forEachIndexed { i, panel ->
            morphs["${panel}_Body"] = geometry.panelWeights(i)
            morphs["${panel}_Screen"] = geometry.panelWeights(i)
        }
        if (geometry.cover != null) morphs["Cover_Glass"] = geometry.coverGlassWeights()

        val hidden = camera.hiddenNodes.toMutableSet()
        listOf("Panel_PairL", "Panel_PairR", "Panel_TriL", "Panel_TriM", "Panel_TriR")
            .filter { it !in geometry.panelNames }
            .forEach { hidden += it }
        val spines = geometry.spines(0f).map { it.node }
        listOf("Spine0_Plate", "Spine1_Plate", "Spine0_Round", "Spine1_Round", "Spine1_Wrap")
            .filter { it !in spines }
            .forEach { hidden += it }
        if (geometry.cover == null) hidden += "Cover"
        val used = buttons.map { it.node }
        (0 until 3).flatMap { listOf("Button$it", "TopButton$it") }.filter { it !in used }.forEach { hidden += it }

        return ResolvedPhoneRig(
            presetId = preset["id"]!!.jsonPrimitive.content,
            widthMm = geometry.openWidthMm,
            heightMm = geometry.openHeightMm,
            depthMm = geometry.depthMm,
            chassisWeights = emptyMap(),
            activeModule = camera.module,
            moduleRootGltfPos = Vec3(0f, 0f, 0f),
            islandParts = camera.islandParts,
            circleParts = camera.circleParts,
            activeSlots = camera.activeSlots,
            hiddenNodes = hidden,
            isTablet = false,
            screenWidthMm = geometry.screenWidthMm,
            screenHeightMm = geometry.screenHeightMm,
            finish = null,
            fold = ResolvedFold(geometry, mounts, morphs),
        )
    }

    private fun matchTabletPreset(presets: List<JsonObject>): JsonObject? {
        val byId = presets.associateBy { it["id"]?.jsonPrimitive?.content.orEmpty() }
        val brand = Build.MANUFACTURER.orEmpty().lowercase()
        val model = Build.MODEL.orEmpty().lowercase()
        val combined = "$brand $model ${Build.DEVICE.orEmpty().lowercase()}"

        val candidateId = when {
            // Tab S8, S9 and S10: the families with a pen strip on the back.
            "sm-x90" in model || "sm-x91" in model || "sm-x92" in model -> "galaxy_tab_s9_ultra"
            "sm-x80" in model || "sm-x81" in model || "sm-x82" in model -> "galaxy_tab_s9_plus"
            "sm-x70" in model || "sm-x71" in model -> "galaxy_tab_s9"
            "sm-x51" in model || "sm-x61" in model -> "galaxy_tab_s9_fe"
            "sm-x21" in model -> "galaxy_tab_a9_plus"
            "pixel tablet" in combined -> "pixel_tablet"
            "23043rp34" in model || "xiaomi pad" in combined -> "xiaomi_pad_6"
            "opd2203" in combined -> "oneplus_pad"
            "tb370" in model -> "lenovo_tab_p12"
            "samsung" in brand -> "galaxy_tab_s9_fe"
            "google" in brand -> "pixel_tablet"
            "xiaomi" in brand || "redmi" in brand -> "xiaomi_pad_6"
            "oneplus" in brand || "oppo" in brand -> "oneplus_pad"
            "lenovo" in brand -> "lenovo_tab_p12"
            else -> "galaxy_tab_s9_fe"
        }

        return byId[candidateId]
    }

    private fun matchDevicePreset(presets: List<JsonObject>): JsonObject? {
        val byId = presets.associateBy { it["id"]?.jsonPrimitive?.content.orEmpty() }
        val model = Build.MODEL.orEmpty().lowercase()
        val device = Build.DEVICE.orEmpty().lowercase()
        val brand = Build.MANUFACTURER.orEmpty().lowercase()
        val combined = "$brand $model $device"

        val candidateId = when {
            // Samsung S Ultra series (S25 Ultra / S24 Ultra SM-S928 / S23 Ultra SM-S918 / S22 Ultra SM-S908)
            "s938" in combined || "s25 ultra" in combined || "s928" in combined || "s24 ultra" in combined -> "galaxy_s25_ultra"
            "s918" in combined || "s23 ultra" in combined -> "galaxy_s23_ultra"
            "s908" in combined || "s22 ultra" in combined -> "galaxy_s22_ultra"
            "s916" in combined || "s23+" in combined || "s23 plus" in combined -> "galaxy_s23_plus"
            "s911" in combined || "s23" in combined || "s921" in combined || "s931" in combined -> "galaxy_s23"
            "s901" in combined || "s22" in combined -> "galaxy_s22"
            "g991" in combined || "s21" in combined -> "galaxy_s21"
            "a556" in combined || "a55" in combined -> "galaxy_a55"
            "a356" in combined || "a35" in combined -> "galaxy_a35"
            // Google Pixel
            "pixel 9 pro xl" in combined -> "pixel_9_pro_xl"
            "pixel 9 pro" in combined -> "pixel_9_pro"
            "pixel 9" in combined -> "pixel_9"
            "pixel 8 pro" in combined -> "pixel_8_pro"
            "pixel 8" in combined -> "pixel_8"
            "pixel 7a" in combined -> "pixel_7a"
            "pixel 6 pro" in combined -> "pixel_6_pro"
            "pixel 6" in combined -> "pixel_6"
            // OnePlus
            "oneplus 13" in combined || "cph2653" in combined || "cph2655" in combined -> "oneplus_13"
            "oneplus 12r" in combined || "cph2609" in combined -> "oneplus_12r"
            "oneplus 12" in combined || "cph2581" in combined || "cph2583" in combined -> "oneplus_12"
            "oneplus 11" in combined || "cph2449" in combined -> "oneplus_11"
            // Xiaomi / Redmi / Poco
            "xiaomi 15" in combined -> "xiaomi_15"
            "14 ultra" in combined -> "xiaomi_14_ultra"
            "14t pro" in combined -> "xiaomi_14t_pro"
            "xiaomi 14" in combined -> "xiaomi_14"
            "poco f6 pro" in combined -> "poco_f6_pro"
            "redmi note 13 pro" in combined -> "redmi_note_13_pro"
            // Nothing / Sony / Asus / Others
            "nothing" in combined -> "nothing_phone_2a"
            "xperia" in combined -> "xperia_1_v"
            "rog" in combined -> "asus_rog_phone_8"
            "magic6" in combined || "honor" in combined -> "honor_magic6_pro"
            "find x7" in combined || "oppo" in combined -> "oppo_find_x7_ultra"
            "x100" in combined || "vivo" in combined -> "vivo_x100_pro"
            "gt5" in combined || "realme" in combined -> "realme_gt5_pro"
            "huawei" in combined -> "huawei_p60_pro"
            // Brand fallbacks
            "samsung" in brand -> "galaxy_s25_ultra"
            "google" in brand -> "pixel_9_pro"
            "xiaomi" in brand || "redmi" in brand || "poco" in brand -> "xiaomi_15"
            "oneplus" in brand -> "oneplus_13"
            else -> "pixel_9_pro"
        }

        return byId[candidateId] ?: byId["galaxy_s25_ultra"] ?: byId["pixel_9_pro"]
    }

    private fun resolvePreset(preset: JsonObject, realScreenAspect: Float?, tablet: Boolean): ResolvedPhoneRig {
        val id = preset["id"]?.jsonPrimitive?.content ?: "generic"
        val bezel = preset["bezel"]!!.jsonObject
        // Presets hold measured bezels, which read heavy on a tablet drawn smaller than itself.
        val bezelScale = if (tablet) TABLET_BEZEL_SCALE else 1f
        val bt = bezel["top"]!!.jsonPrimitive.float * bezelScale
        val bb = bezel["bottom"]!!.jsonPrimitive.float * bezelScale
        val bl = bezel["left"]!!.jsonPrimitive.float * bezelScale
        val br = bezel["right"]!!.jsonPrimitive.float * bezelScale

        var h = preset["h"]!!.jsonPrimitive.float
        var w = preset["w"]!!.jsonPrimitive.float

        // Always adapt width/height to the device's real screen aspect ratio while staying in rig bounds.
        val aspectRange = if (tablet) 0.55f..0.95f else 0.38f..0.62f
        val widthRange = if (tablet) 70f..250f else 70f..81.2f
        val heightRange = if (tablet) 140f..350f else 140f..170.8f
        if (realScreenAspect != null && realScreenAspect in aspectRange) {
            val targetScreenW = (h - bt - bb) * realScreenAspect
            val targetW = targetScreenW + bl + br
            if (targetW in widthRange) {
                w = targetW
            } else {
                w = targetW.coerceIn(widthRange)
                val targetScreenH = (w - bl - br) / realScreenAspect
                h = (targetScreenH + bt + bb).coerceIn(heightRange)
            }
        }

        // Tablets can be thinner than the Depth_Thicker key's minimum, which then extrapolates.
        val d = preset["d"]!!.jsonPrimitive.float.coerceIn(if (tablet) 5f else 5.88f, 10.5f)
        var corner = preset["corner"]!!.jsonPrimitive.float
        var displayCorner = preset["display_corner"]!!.jsonPrimitive.float
        var edgeFront = preset["edge_front"]!!.jsonPrimitive.float
        var edgeBack = preset["edge_back"]!!.jsonPrimitive.float
        val rail = preset["rail"]?.jsonPrimitive?.floatOrNull ?: 0f
        val waterfall = preset["waterfall"]?.jsonPrimitive?.floatOrNull ?: 0f

        // Mirror clamp_phone() from phone_preview.py.
        val minBezel = minOf(bt, bb, bl, br)
        if (edgeFront > minBezel - 0.4f) edgeFront = maxOf(0.2f, minBezel - 0.4f)
        if (edgeFront + edgeBack > d - 0.8f) edgeBack = maxOf(0.2f, d - 0.8f - edgeFront)
        if (corner > min(w, h) / 2f) corner = min(w, h) / 2f
        val minDisplayCorner = corner - minBezel - 0.5f
        if (displayCorner < minDisplayCorner) displayCorner = minDisplayCorner

        fun norm(value: Float, lo: Float, hi: Float): Float = ((value - lo) / (hi - lo)).coerceIn(0f, 1f)
        // Tablet bezels and thickness reach past the phone ranges; the keys are linear, so they extrapolate.
        fun stretch(value: Float, lo: Float, hi: Float): Float =
            if (tablet) ((value - lo) / (hi - lo)).coerceIn(-0.5f, 2f) else norm(value, lo, hi)
        val lightning = preset["port"]?.jsonPrimitive?.contentOrNull == "lightning"

        val chassisWeights = linkedMapOf(
            "Aspect_Taller" to if (tablet) 0f else norm(h, 140f, 170.8f),
            "Aspect_Wider" to if (tablet) 0f else norm(w, 70f, 81.2f),
            "Tablet_Taller" to if (tablet) norm(h, 140f, 350f) else 0f,
            "Tablet_Wider" to if (tablet) norm(w, 70f, 250f) else 0f,
            "Port_Lightning" to if (lightning) 1f else 0f,
            "Corner_Rounder" to norm(corner, 2f, 14f),
            "Rail_Curved" to rail.coerceIn(0f, 1f),
            "Screen_Waterfall" to waterfall.coerceIn(0f, 1f),
            "Depth_Thicker" to stretch(d, 5.88f, 10.5f),
            "Bezel_Top" to stretch(bt, 1.6f, 9.0f),
            "Bezel_Bottom" to stretch(bb, 1.6f, 9.0f),
            "Bezel_Left" to stretch(bl, 1.6f, 9.0f),
            "Bezel_Right" to stretch(br, 1.6f, 9.0f),
            "Edge_Front_Rounder" to norm(edgeFront, 0.2f, 2.5f),
            "Edge_Back_Rounder" to norm(edgeBack, 0.2f, 4.0f),
            "Display_Corner_Rounder" to norm(displayCorner, 0.5f, 12.0f),
            "Screen_Corner_Cut" to screenCornerCut(corner, minBezel),
        )

        val effectiveDepth = (0.042f + chassisWeights.getValue("Depth_Thicker") * (0.075f - 0.042f)) * RIG_UNIT_MM

        val camera = solveCamera(preset["camera"]!!.jsonObject, w)
        val mod = camera.module
        val originLeft = camera.originLeft
        val originTop = camera.originTop
        val islandParts = camera.islandParts.toMutableList()
        val circleParts = camera.circleParts
        val activeSlots = camera.activeSlots
        val hiddenNodes = camera.hiddenNodes.toMutableSet()

        // Buttons and the pen strip are placed like camera island parts: a position plus morph weights.
        val railMidMm = (edgeFront - edgeBack) / 2f
        val railBulgeMm = rail.coerceIn(0f, 1f) * RAIL_BULGE_MM
        var sideButtons = 0
        var topButtons = 0
        val buttons = preset["buttons"]?.jsonArray?.map { it.jsonObject }
        for (button in buttons ?: defaultButtons(tablet)) {
            val edge = button["side"]!!.jsonPrimitive.content
            val at = button["at"]!!.jsonPrimitive.float
            val length = button["len"]!!.jsonPrimitive.float
            // The stub is centred this far inside the surface it sticks out of.
            val inset = BUTTON_HALF_MM - (button["proud"]?.jsonPrimitive?.floatOrNull ?: BUTTON_PROUD_MM)
            val node: String
            val pos: Vec3
            if (edge == "top") {
                if (topButtons >= TOP_BUTTONS) continue
                node = "TopButton${topButtons++}"
                pos = blenderToGltf((w / 2f - at) / RIG_UNIT_MM, railMidMm / RIG_UNIT_MM, (h / 2f + railBulgeMm - inset) / RIG_UNIT_MM)
            } else {
                if (sideButtons >= SIDE_BUTTONS) continue
                node = "Button${sideButtons++}"
                val x = (w / 2f + railBulgeMm - inset) * if (edge == "left") -1f else 1f
                pos = blenderToGltf(x / RIG_UNIT_MM, railMidMm / RIG_UNIT_MM, (h / 2f - at) / RIG_UNIT_MM)
            }
            islandParts += ResolvedIslandPart(node, pos, mapOf("Button_Longer" to norm(length, 4f, 40f)), "")
        }
        for (i in sideButtons until SIDE_BUTTONS) hiddenNodes += "Button$i"
        for (i in topButtons until TOP_BUTTONS) hiddenNodes += "TopButton$i"

        val strip = preset["strip"]?.jsonObject
        if (strip != null) {
            val center = strip["center"]!!.jsonPrimitive.float
            val top = strip["top"]!!.jsonPrimitive.float
            val length = strip["length"]!!.jsonPrimitive.float
            islandParts += ResolvedIslandPart(
                nodeName = "Back_Strip",
                gltfPos = blenderToGltf(
                    (w / 2f - center) / RIG_UNIT_MM,
                    (effectiveDepth / 2f) / RIG_UNIT_MM,
                    (h / 2f - top - length / 2f) / RIG_UNIT_MM,
                ),
                morphWeights = mapOf(
                    "Strip_Wider" to norm(strip["width"]!!.jsonPrimitive.float, 4f, 14f),
                    "Strip_Longer" to norm(length, 20f, 250f),
                ),
                topKind = "",
            )
        } else {
            hiddenNodes += "Back_Strip"
        }

        val moduleRootGltfPos = blenderToGltf(
            (w / 2f - originLeft) / RIG_UNIT_MM,
            (effectiveDepth / 2f) / RIG_UNIT_MM,
            (h / 2f - originTop) / RIG_UNIT_MM,
        )

        return ResolvedPhoneRig(
            presetId = id,
            widthMm = w,
            heightMm = h,
            depthMm = effectiveDepth,
            chassisWeights = chassisWeights,
            activeModule = mod,
            moduleRootGltfPos = moduleRootGltfPos,
            islandParts = islandParts,
            circleParts = circleParts,
            activeSlots = activeSlots,
            hiddenNodes = hiddenNodes,
            isTablet = tablet,
            screenWidthMm = w - bl - br,
            screenHeightMm = h - bt - bb,
            finish = preset["finish"]?.jsonPrimitive?.contentOrNull?.let { hex ->
                Color(0xFF000000L or hex.removePrefix("#").toLong(16))
            },
        )
    }

    /** A preset's camera module for a face [faceWidthMm] wide: its parts and lens slots relative to the module root. */
    private fun solveCamera(cam: JsonObject, faceWidthMm: Float): CameraSolution {
        val mod = cam["module"]!!.jsonPrimitive.content
        val frame = cam["frame"]?.jsonPrimitive?.content ?: "housing_tl"
        val hs = cam["housing"]?.jsonObject

        val allModules = listOf("Camera_Rings", "Camera_Island", "Camera_Circle")
        val hiddenNodes = mutableSetOf<String>()
        allModules.filter { it != mod }.forEach { hiddenNodes += it }

        val originLeft: Float
        val originTop: Float
        val refLeft: Float
        val refTop: Float
        val islandParts = mutableListOf<ResolvedIslandPart>()
        val circleParts = mutableListOf<ResolvedCirclePart>()
        val zones = mutableListOf<Pair<(Float, Float) -> Boolean, Float>>()

        when (mod) {
            "Camera_Island" -> {
                val rect = hs!!["rect"]?.jsonArray
                val hl: Float
                val ht: Float
                val hw: Float
                val hh: Float
                if (rect != null) {
                    hl = rect[0].jsonPrimitive.float
                    ht = rect[1].jsonPrimitive.float
                    hw = rect[2].jsonPrimitive.float
                    hh = rect[3].jsonPrimitive.float
                } else {
                    val m = hs["margin"]!!.jsonObject
                    hl = m["left"]?.jsonPrimitive?.floatOrNull ?: 0f
                    ht = m["top"]!!.jsonPrimitive.float
                    hw = faceWidthMm - hl - (m["right"]?.jsonPrimitive?.floatOrNull ?: 0f)
                    hh = hs["h"]!!.jsonPrimitive.float
                }
                val hHeight = hs["height"]!!.jsonPrimitive.float
                val hBevel = hs["bevel"]?.jsonPrimitive?.floatOrNull ?: 0.4f
                val hRadius = parseRadius(hs["radius"], hw, hh, 2f)
                val hTop = hs["top"]?.jsonPrimitive?.content ?: "glass"

                originLeft = hl + hw / 2f
                originTop = ht + hh / 2f
                val ref = when (frame) {
                    "housing_center" -> originLeft to originTop
                    "phone" -> 0f to 0f
                    else -> hl to ht
                }
                refLeft = ref.first
                refTop = ref.second

                islandParts += ResolvedIslandPart(
                    nodeName = "Camera_Island_Housing",
                    gltfPos = blenderToGltf(0f, 0f, 0f),
                    morphWeights = solveHousingWeights(hw, hh, hRadius, hHeight, hBevel),
                    topKind = hTop,
                )
                zones += Pair({ dx: Float, dz: Float -> abs(dx) <= hw / 2f && abs(dz) <= hh / 2f }, hHeight)

                val inner = cam["inner"]?.jsonObject
                if (inner != null) {
                    val ins = inner["inset"]!!.jsonObject
                    val il = ins["left"]?.jsonPrimitive?.floatOrNull ?: 0f
                    val ir = ins["right"]?.jsonPrimitive?.floatOrNull ?: 0f
                    val itop = ins["top"]?.jsonPrimitive?.floatOrNull ?: 0f
                    val ib = ins["bottom"]?.jsonPrimitive?.floatOrNull ?: 0f
                    val iw = hw - il - ir
                    val ih = hh - itop - ib
                    val icx = (hl + il + iw / 2f) - originLeft
                    val icy = (ht + itop + ih / 2f) - originTop
                    val iHeight = inner["height"]?.jsonPrimitive?.floatOrNull ?: 0.6f
                    val iBevel = inner["bevel"]?.jsonPrimitive?.floatOrNull ?: 0.3f
                    val iRadius = parseRadius(inner["radius"], iw, ih, min(iw, ih) / 2f - 0.3f)
                    val iTop = inner["top"]?.jsonPrimitive?.content ?: "black"

                    islandParts += ResolvedIslandPart(
                        nodeName = "Camera_Island_Inner",
                        gltfPos = blenderToGltf(-icx / RIG_UNIT_MM, hHeight / RIG_UNIT_MM, -icy / RIG_UNIT_MM),
                        morphWeights = solveHousingWeights(iw, ih, iRadius, iHeight, iBevel),
                        topKind = iTop,
                    )
                    zones.add(0, Pair({ dx: Float, dz: Float -> abs(dx - icx) <= iw / 2f && abs(dz - icy) <= ih / 2f }, hHeight + iHeight))
                } else {
                    hiddenNodes += "Camera_Island_Inner"
                }
            }

            "Camera_Circle" -> {
                val center = hs!!["center"]!!.jsonArray
                originLeft = center[0].jsonPrimitive.float
                originTop = center[1].jsonPrimitive.float
                val diam = hs["d"]!!.jsonPrimitive.float
                val hTop = hs["top"]?.jsonPrimitive?.content ?: "metal"
                val ref = when (frame) {
                    "housing_tl" -> (originLeft - diam / 2f) to (originTop - diam / 2f)
                    "phone" -> 0f to 0f
                    else -> originLeft to originTop
                }
                refLeft = ref.first
                refTop = ref.second

                val s = (diam / RIG_UNIT_MM) / (2f * CIRCLE_R)
                val topMm = CIRCLE_H * RIG_UNIT_MM * s
                circleParts += ResolvedCirclePart(
                    nodeName = "Camera_Circle_Housing",
                    gltfPos = Vec3(0f, 0f, 0f),
                    uniformScale = s,
                    topKind = hTop,
                )

                val inner = cam["inner"]?.jsonObject
                if (inner != null) {
                    val iDiam = inner["d"]!!.jsonPrimitive.float
                    val si = (iDiam / RIG_UNIT_MM) / (2f * CIRCLE_INNER_R)
                    val iTop = inner["top"]?.jsonPrimitive?.content ?: "black"
                    circleParts += ResolvedCirclePart(
                        nodeName = "Camera_Circle_Inner",
                        gltfPos = blenderToGltf(0f, topMm / RIG_UNIT_MM, 0f),
                        uniformScale = si,
                        topKind = iTop,
                    )
                    zones += Pair({ dx: Float, dz: Float -> hypot(dx, dz) <= iDiam / 2f }, topMm + CIRCLE_INNER_H * RIG_UNIT_MM * si)
                } else {
                    hiddenNodes += "Camera_Circle_Inner"
                }
                zones += Pair({ dx: Float, dz: Float -> hypot(dx, dz) <= diam / 2f }, topMm)
            }

            else -> {
                val orig = cam["origin"]?.jsonArray
                originLeft = orig?.get(0)?.jsonPrimitive?.floatOrNull ?: (faceWidthMm * 0.3f)
                originTop = orig?.get(1)?.jsonPrimitive?.floatOrNull ?: 30f
                refLeft = 0f
                refTop = 0f
            }
        }

        fun baseY(left: Float, top: Float, lift: Float = 0f): Float {
            val dx = left - originLeft
            val dz = top - originTop
            for ((inside, ymm) in zones) {
                if (inside(dx, dz)) return (ymm + lift) / RIG_UNIT_MM
            }
            return lift / RIG_UNIT_MM
        }

        val activeSlots = mutableListOf<ResolvedSlot>()
        val elements = cam["elements"]?.jsonArray ?: JsonArray(emptyList())
        var lensIdx = 0
        var auxIdx = 0
        var hasFlash = false

        for (el in elements) {
            val obj = el.jsonObject
            val kind = obj["kind"]!!.jsonPrimitive.content
            val at = obj["at"]!!.jsonArray
            val left = refLeft + at[0].jsonPrimitive.float
            val top = refTop + at[1].jsonPrimitive.float
            val r = obj["r"]!!.jsonPrimitive.float
            val lift = obj["lift"]?.jsonPrimitive?.floatOrNull ?: 0f

            when (kind) {
                "lens" -> if (lensIdx < 6) {
                    activeSlots += ResolvedSlot(
                        nodeName = "${mod}_Lens$lensIdx",
                        gltfPos = blenderToGltf((originLeft - left) / RIG_UNIT_MM, baseY(left, top, lift), (originTop - top) / RIG_UNIT_MM),
                        uniformScale = (r / RIG_UNIT_MM) / LENS_R,
                    )
                    lensIdx++
                }

                "flash" -> if (!hasFlash) {
                    activeSlots += ResolvedSlot(
                        nodeName = "${mod}_Flash",
                        gltfPos = blenderToGltf((originLeft - left) / RIG_UNIT_MM, baseY(left, top, lift), (originTop - top) / RIG_UNIT_MM),
                        uniformScale = (r / RIG_UNIT_MM) / FLASH_R,
                    )
                    hasFlash = true
                }

                "aux" -> if (auxIdx < 2) {
                    activeSlots += ResolvedSlot(
                        nodeName = "${mod}_Aux$auxIdx",
                        gltfPos = blenderToGltf((originLeft - left) / RIG_UNIT_MM, baseY(left, top, lift), (originTop - top) / RIG_UNIT_MM),
                        uniformScale = (r / RIG_UNIT_MM) / AUX_R,
                    )
                    auxIdx++
                }
            }
        }

        for (i in lensIdx until 6) hiddenNodes += "${mod}_Lens$i"
        if (!hasFlash) hiddenNodes += "${mod}_Flash"
        for (j in auxIdx until 2) hiddenNodes += "${mod}_Aux$j"

        return CameraSolution(mod, originLeft, originTop, islandParts, circleParts, activeSlots, hiddenNodes)
    }

    /** Volume above power on the right, for a preset that does not list its buttons. */
    private fun defaultButtons(tablet: Boolean): List<JsonObject> =
        (if (tablet) listOf(58f to 10f, 78f to 18f) else listOf(38f to 20f, 62f to 11f)).map { (at, length) ->
            JsonObject(
                mapOf("side" to JsonPrimitive("right"), "at" to JsonPrimitive(at), "len" to JsonPrimitive(length)),
            )
        }

    /** The screen plane's corners are cut only where a square corner would stick out of the body. */
    private fun screenCornerCut(corner: Float, minBezel: Float): Float {
        val need = 0.293f * corner - minBezel
        return if (need > 0f) (2f * (need + 0.15f) / 4f).coerceAtMost(1f) else 0f
    }

    private fun parseRadius(elem: kotlinx.serialization.json.JsonElement?, w: Float, h: Float, fallback: Float): Float {
        val prim = elem as? JsonPrimitive ?: return fallback
        if (prim.contentOrNull == "pill") return min(w, h) / 2f - 0.3f
        return prim.floatOrNull ?: fallback
    }

    private fun solveHousingWeights(w: Float, h: Float, r: Float, height: Float, bevel: Float): Map<String, Float> {
        fun norm(v: Float, lo: Float, hi: Float): Float = ((v - lo) / (hi - lo)).coerceIn(0f, 1f)
        return mapOf(
            "Housing_Wider" to norm(w, 11.2f, 84.0f),
            "Housing_Taller" to norm(h, 11.2f, 70.0f),
            "Housing_Rounder" to norm(r, 1.0f, 20.0f),
            "Housing_Higher" to norm(height, 0.6f, 3.0f),
            "Housing_Bevel" to norm(bevel, 0.3f, 1.5f),
        )
    }

    /** Blender (x=width, y=depth, z=height) -> glTF / Filament (x, z, -y). */
    private fun blenderToGltf(bx: Float, by: Float, bz: Float): Vec3 = Vec3(bx, bz, -by)
}
