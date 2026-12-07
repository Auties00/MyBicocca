package it.attendance100.mybicocca.ui.screen.onboarding.component.phone3d

import android.content.Context
import android.os.Build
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

internal data class Vec3(val x: Float, val y: Float, val z: Float)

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
)

internal object PhoneRigPresetCatalog {
    private val json = Json { ignoreUnknownKeys = true }

    @Volatile
    private var cachedPresets: List<JsonObject>? = null

    fun resolveForCurrentDevice(
        context: Context,
        realScreenAspect: Float?,
    ): ResolvedPhoneRig {
        val presets = loadPresets(context)
        val matched = matchDevicePreset(presets) ?: presets.firstOrNull()
        requireNotNull(matched) { "No phone presets found in assets/models/phone_presets.json" }
        return resolvePreset(matched, realScreenAspect)
    }

    private fun loadPresets(context: Context): List<JsonObject> {
        cachedPresets?.let { return it }
        val text = context.assets.open("models/phone_presets.json").bufferedReader().use { it.readText() }
        val parsed = json.parseToJsonElement(text).jsonArray.map { it.jsonObject }
        cachedPresets = parsed
        return parsed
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

    private fun resolvePreset(preset: JsonObject, realScreenAspect: Float?): ResolvedPhoneRig {
        val id = preset["id"]?.jsonPrimitive?.content ?: "generic"
        val bezel = preset["bezel"]!!.jsonObject
        val bt = bezel["top"]!!.jsonPrimitive.float
        val bb = bezel["bottom"]!!.jsonPrimitive.float
        val bl = bezel["left"]!!.jsonPrimitive.float
        val br = bezel["right"]!!.jsonPrimitive.float

        var h = preset["h"]!!.jsonPrimitive.float
        var w = preset["w"]!!.jsonPrimitive.float

        // Always adapt width/height to the device's real screen aspect ratio while staying in rig bounds.
        if (realScreenAspect != null && realScreenAspect in 0.38f..0.62f) {
            val targetScreenW = (h - bt - bb) * realScreenAspect
            val targetW = targetScreenW + bl + br
            if (targetW in 70f..81.2f) {
                w = targetW
            } else {
                w = targetW.coerceIn(70f, 81.2f)
                val targetScreenH = (w - bl - br) / realScreenAspect
                h = (targetScreenH + bt + bb).coerceIn(140f, 170.8f)
            }
        }

        val d = preset["d"]!!.jsonPrimitive.float.coerceIn(5.88f, 10.5f)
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

        val chassisWeights = linkedMapOf(
            "Aspect_Taller" to norm(h, 140f, 170.8f),
            "Aspect_Wider" to norm(w, 70f, 81.2f),
            "Corner_Rounder" to norm(corner, 2f, 14f),
            "Rail_Curved" to rail.coerceIn(0f, 1f),
            "Screen_Waterfall" to waterfall.coerceIn(0f, 1f),
            "Depth_Thicker" to norm(d, 5.88f, 10.5f),
            "Bezel_Top" to norm(bt, 1.6f, 9.0f),
            "Bezel_Bottom" to norm(bb, 1.6f, 9.0f),
            "Bezel_Left" to norm(bl, 1.6f, 9.0f),
            "Bezel_Right" to norm(br, 1.6f, 9.0f),
            "Edge_Front_Rounder" to norm(edgeFront, 0.2f, 2.5f),
            "Edge_Back_Rounder" to norm(edgeBack, 0.2f, 4.0f),
            "Display_Corner_Rounder" to norm(displayCorner, 0.5f, 12.0f),
        )

        val effectiveDepth = (0.042f + chassisWeights.getValue("Depth_Thicker") * (0.075f - 0.042f)) * RIG_UNIT_MM

        val cam = preset["camera"]!!.jsonObject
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
                    hw = w - hl - (m["right"]?.jsonPrimitive?.floatOrNull ?: 0f)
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
                originLeft = orig?.get(0)?.jsonPrimitive?.floatOrNull ?: (w * 0.3f)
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
        )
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
