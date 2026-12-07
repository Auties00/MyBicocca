package it.attendance100.mybicocca.ui.screen.onboarding.component.phone3d

import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Matrix as AndroidMatrix
import android.graphics.Paint
import android.graphics.Path as AndroidPath
import android.graphics.Rect
import android.graphics.RectF
import android.opengl.Matrix
import android.os.Build
import android.view.Choreographer
import android.view.Surface
import android.view.TextureView
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.graphics.shapes.RoundedPolygon
import androidx.graphics.shapes.toPath
import com.google.android.filament.Camera
import com.google.android.filament.Engine
import com.google.android.filament.EntityManager
import com.google.android.filament.Filament
import com.google.android.filament.IndirectLight
import com.google.android.filament.LightManager
import com.google.android.filament.Renderer
import com.google.android.filament.Scene
import com.google.android.filament.SwapChain
import com.google.android.filament.Texture
import com.google.android.filament.TextureSampler
import com.google.android.filament.View
import com.google.android.filament.Viewport
import com.google.android.filament.android.TextureHelper
import com.google.android.filament.android.UiHelper
import com.google.android.filament.gltfio.AssetLoader
import com.google.android.filament.gltfio.FilamentAsset
import com.google.android.filament.gltfio.Gltfio
import com.google.android.filament.gltfio.ResourceLoader
import com.google.android.filament.gltfio.UbershaderProvider
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.LocalHardwareFinish
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.min

private val FilamentInitialized = AtomicBoolean(false)

private fun ensureFilamentInitialized() {
    if (FilamentInitialized.compareAndSet(false, true)) {
        Filament.init()
        Gltfio.init()
    }
}

/** Exact cutout geometry read from the running device's [android.view.DisplayCutout]. */
internal data class DeviceCutoutGeometry(
    /** Exact Path from API 31+ [android.view.DisplayCutout.getCutoutPath], in portrait screen px. */
    val exactPath: AndroidPath?,
    val portraitWidthPx: Float,
    val portraitHeightPx: Float,
    /** Fallback normalized rects for API 28–30. */
    val fallbackRects: List<NormalizedCutoutRect>,
)

/** Live 3D pose driven from Compose animation + gyroscope every frame. */
internal data class Phone3DPose(
    /** Rotation around X axis in degrees (0 = upright, -76 = flat screen-up, +76 = flat back-up). */
    val pitchDeg: Float = -18f,
    /** Rotation around Y axis in degrees (0 = screen toward camera, ±180 = back toward camera). */
    val yawDeg: Float = -14f,
    /** Rotation around Z axis in degrees. */
    val rollDeg: Float = 0f,
    /** Uniform model scale. */
    val scale: Float = 1f,
    /** Horizontal translation in Filament world units (+X = right). */
    val offsetX: Float = 0f,
    /** Vertical translation in Filament world units (+Y = up). */
    val offsetY: Float = 0f,
)

/**
 * Renders the parametric `phone_rig.glb` in Google Filament on a transparent [TextureView] with
 * flat/cel monochromatic shading slightly lighter than the app background, morphed to the user's
 * phone preset + real screen aspect ratio, and displaying the MyBicocca logo + real DisplayCutout.
 */
@Composable
internal fun FilamentPhone3DView(
    poseProvider: () -> Phone3DPose,
    modifier: Modifier = Modifier,
    hardwareColor: Color? = LocalHardwareFinish.current?.color,
    onFirstFrameRendered: () -> Unit = {},
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val inspection = LocalInspectionMode.current

    // Physical Samsung finish when resolved (zero-flicker from startup), otherwise monochromatic
    // cel palette derived from the active Material You surface.
    val bodyColor = remember(hardwareColor, scheme.surface, scheme.onSurface, dark) {
        hardwareColor ?: lerp(scheme.surface, scheme.onSurface, if (dark) 0.24f else 0.14f)
    }
    val frameColor = remember(hardwareColor, bodyColor, scheme.onSurface) {
        if (hardwareColor != null) {
            if (hardwareColor.luminance() < 0.35f) {
                lerp(hardwareColor, Color.White, 0.22f)
            } else {
                lerp(hardwareColor, Color.Black, 0.12f)
            }
        } else {
            lerp(bodyColor, scheme.onSurface, 0.12f)
        }
    }
    val bumpColor = remember(hardwareColor, bodyColor, scheme.onSurface) {
        if (hardwareColor != null) {
            if (hardwareColor.luminance() < 0.35f) {
                lerp(hardwareColor, Color.White, 0.08f)
            } else {
                lerp(hardwareColor, Color.Black, 0.05f)
            }
        } else {
            lerp(bodyColor, scheme.onSurface, 0.07f)
        }
    }
    val lensRingColor = remember(hardwareColor, bodyColor, scheme.onSurface) {
        if (hardwareColor != null) {
            if (hardwareColor.luminance() < 0.35f) {
                lerp(hardwareColor, Color.White, 0.30f)
            } else {
                lerp(hardwareColor, Color.Black, 0.22f)
            }
        } else {
            lerp(bodyColor, scheme.onSurface, 0.20f)
        }
    }
    // Real display glass bezels are always obsidian black in both light and dark mode.
    val bezelColor = Color(0xFF141416)
    // Screen uses a clean themed surface (slightly lifted in dark mode, bright in light mode)
    // with soft M3 Expressive watermark shapes + centered logo.
    val screenBgColor = remember(scheme.surfaceContainerHigh, scheme.surfaceContainerLowest, dark) {
        if (dark) {
            scheme.surfaceContainerHigh
        } else {
            lerp(scheme.surfaceContainerLowest, Color.White, 0.75f)
        }
    }
    val shapeTintPrimary = remember(scheme.primaryContainer, scheme.primary, dark) {
        if (dark) {
            scheme.primaryContainer.copy(alpha = 0.58f)
        } else {
            lerp(scheme.primaryContainer, scheme.primary, 0.35f).copy(alpha = 0.72f)
        }
    }
    val shapeTintSecondary = remember(scheme.secondaryContainer, scheme.secondary, dark) {
        if (dark) {
            scheme.secondaryContainer.copy(alpha = 0.50f)
        } else {
            lerp(scheme.secondaryContainer, scheme.secondary, 0.32f).copy(alpha = 0.66f)
        }
    }
    val shapeTintTertiary = remember(scheme.tertiaryContainer, scheme.tertiary, dark) {
        if (dark) {
            scheme.tertiaryContainer.copy(alpha = 0.48f)
        } else {
            lerp(scheme.tertiaryContainer, scheme.tertiary, 0.32f).copy(alpha = 0.64f)
        }
    }

    if (inspection) {
        // Lightweight Compose fallback in Android Studio LayoutLib previews.
        Box(modifier = modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Box(
                modifier = Modifier
                    .fillMaxHeight(0.76f)
                    .aspectRatio(9f / 19.5f)
                    .clip(RoundedCornerShape(26.dp))
                    .background(bodyColor)
                    .border(2.dp, frameColor, RoundedCornerShape(26.dp)),
            )
        }
        return
    }

    val context = LocalContext.current
    val hostView = LocalView.current
    val latestPoseProvider = rememberUpdatedState(poseProvider)
    val latestOnFirstFrame = rememberUpdatedState(onFirstFrameRendered)

    // Always read the real screen aspect ratio and real DisplayCutout from the running device.
    val (realAspect, cutoutGeometry) = remember(hostView) {
        readRealScreenMetrics(context, hostView)
    }
    val resolvedRig = remember(context, realAspect) {
        PhoneRigPresetCatalog.resolveForCurrentDevice(context, realAspect)
    }

    // Keep one controller per rig (never recreate on theme load so TextureView stays attached!).
    val controller = remember(resolvedRig) {
        FilamentPhoneController(
            context = context.applicationContext,
            rig = resolvedRig,
            cutoutGeometry = cutoutGeometry,
            dark = dark,
            bodyColor = bodyColor,
            frameColor = frameColor,
            bumpColor = bumpColor,
            lensRingColor = lensRingColor,
            bezelColor = bezelColor,
            screenBgColor = screenBgColor,
            shapeTintPrimary = shapeTintPrimary,
            shapeTintSecondary = shapeTintSecondary,
            shapeTintTertiary = shapeTintTertiary,
            poseProvider = { latestPoseProvider.value() },
            onFirstFrameRendered = { latestOnFirstFrame.value() },
        )
    }

    DisposableEffect(controller) {
        onDispose { controller.destroy() }
    }

    AndroidView(
        modifier = modifier.fillMaxSize(),
        factory = { ctx ->
            TextureView(ctx).apply {
                isOpaque = false
                controller.attach(this)
            }
        },
        update = {
            controller.updateAppearance(
                dark = dark,
                bodyColor = bodyColor,
                frameColor = frameColor,
                bumpColor = bumpColor,
                lensRingColor = lensRingColor,
                bezelColor = bezelColor,
                screenBgColor = screenBgColor,
                shapeTintPrimary = shapeTintPrimary,
                shapeTintSecondary = shapeTintSecondary,
                shapeTintTertiary = shapeTintTertiary,
            )
        },
    )
}

/** Normalized cutout rectangle in screen `[0, 1]` UV coordinates (API 28–30 fallback). */
@Immutable
internal data class NormalizedCutoutRect(
    val left: Float,
    val top: Float,
    val right: Float,
    val bottom: Float,
)

private fun readRealScreenMetrics(
    context: Context,
    hostView: android.view.View,
): Pair<Float?, DeviceCutoutGeometry> {
    val metrics = context.resources.displayMetrics
    val rawW = metrics.widthPixels.toFloat()
    val rawH = metrics.heightPixels.toFloat()
    val portraitW = min(rawW, rawH)
    val portraitH = maxOf(rawW, rawH)
    val aspect = if (portraitW > 0f && portraitH > 0f) portraitW / portraitH else null

    var exactPath: AndroidPath? = null
    val cutoutRects = mutableListOf<NormalizedCutoutRect>()

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && portraitW > 0f && portraitH > 0f) {
        val displayCutout = hostView.rootWindowInsets?.displayCutout
        if (displayCutout != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                // Exact punch-hole / pill / teardrop / notch geometry at its real (x, y) coordinates.
                displayCutout.cutoutPath?.let { exactPath = AndroidPath(it) }
            }
            val rects: List<Rect> = displayCutout.boundingRects
            for (r in rects) {
                if (r.width() > 0 && r.height() > 0 && r.top < portraitH * 0.15f) {
                    cutoutRects += NormalizedCutoutRect(
                        left = (r.left / portraitW).coerceIn(0f, 1f),
                        top = (r.top / portraitH).coerceIn(0f, 1f),
                        right = (r.right / portraitW).coerceIn(0f, 1f),
                        bottom = (r.bottom / portraitH).coerceIn(0f, 1f),
                    )
                }
            }
        }
    }
    return aspect to DeviceCutoutGeometry(
        exactPath = exactPath,
        portraitWidthPx = portraitW,
        portraitHeightPx = portraitH,
        fallbackRects = cutoutRects,
    )
}

private class FilamentPhoneController(
    private val context: Context,
    private val rig: ResolvedPhoneRig,
    private val cutoutGeometry: DeviceCutoutGeometry,
    private var dark: Boolean,
    private var bodyColor: Color,
    private var frameColor: Color,
    private var bumpColor: Color,
    private var lensRingColor: Color,
    private var bezelColor: Color,
    private var screenBgColor: Color,
    private var shapeTintPrimary: Color,
    private var shapeTintSecondary: Color,
    private var shapeTintTertiary: Color,
    private val poseProvider: () -> Phone3DPose,
    private val onFirstFrameRendered: () -> Unit,
) {
    private val engine: Engine
    private val renderer: Renderer
    private val scene: Scene
    private val view: View
    private val camera: Camera
    private val cameraEntity: Int
    private val keyLightEntity: Int
    private val rimLightEntity: Int
    private val indirectLight: IndirectLight
    private val assetLoader: AssetLoader
    private val resourceLoader: ResourceLoader
    private val asset: FilamentAsset?
    private var screenTexture: Texture?
    private val uiHelper: UiHelper
    private val choreographer = Choreographer.getInstance()

    private var swapChain: SwapChain? = null
    private var destroyed = false
    private var attached = false
    private var renderedFrames = 0
    private var notifiedReady = false
    private val tempMatrix = FloatArray(16)

    private val frameCallback = object : Choreographer.FrameCallback {
        override fun doFrame(frameTimeNanos: Long) {
            if (destroyed || !attached) return
            choreographer.postFrameCallback(this)
            val chain = swapChain ?: return
            if (!uiHelper.isReadyToRender) return

            applyRootPose(poseProvider())
            if (renderer.beginFrame(chain, frameTimeNanos)) {
                renderer.render(view)
                renderer.endFrame()
                // Wait for 2 completed frames so shader compile & TextureView presentation finish
                // before signaling readiness (prevents mid-animation pop-in on cold launch).
                renderedFrames++
                if (!notifiedReady && renderedFrames >= 2) {
                    notifiedReady = true
                    onFirstFrameRendered()
                }
            }
        }
    }

    init {
        ensureFilamentInitialized()
        engine = Engine.create()
        renderer = engine.createRenderer()
        scene = engine.createScene()
        view = engine.createView()
        cameraEntity = EntityManager.get().create()
        camera = engine.createCamera(cameraEntity)

        view.scene = scene
        view.camera = camera
        view.blendMode = View.BlendMode.TRANSLUCENT
        view.isPostProcessingEnabled = true
        view.antiAliasing = View.AntiAliasing.FXAA
        view.multiSampleAntiAliasingOptions = View.MultiSampleAntiAliasingOptions().apply {
            enabled = true
            sampleCount = 4
        }
        // Subtle SSAO adds soft contact darkening around camera rings/islands & crevices
        // without muddying the clean cel/flat look.
        view.ambientOcclusionOptions = View.AmbientOcclusionOptions().apply {
            enabled = true
            intensity = 0.65f
            radius = 0.08f
            quality = View.QualityLevel.MEDIUM
        }
        renderer.clearOptions = Renderer.ClearOptions().apply {
            clear = true
        }

        // Bright, flat spherical-harmonic ambient light so cel shadows never crush to black.
        val sh = floatArrayOf(
            1.2f, 1.2f, 1.2f,
            0.12f, 0.12f, 0.12f,
            0.15f, 0.15f, 0.15f,
            0.05f, 0.05f, 0.05f,
            0f, 0f, 0f,
            0f, 0f, 0f,
            0f, 0f, 0f,
            0f, 0f, 0f,
            0f, 0f, 0f,
        )
        indirectLight = IndirectLight.Builder()
            .irradiance(3, sh)
            .intensity(42_000f)
            .build(engine)
        scene.indirectLight = indirectLight

        // Key light from upper-left-front for crisp cel highlights on rails and camera bump.
        keyLightEntity = EntityManager.get().create()
        LightManager.Builder(LightManager.Type.DIRECTIONAL)
            .color(1.0f, 1.0f, 1.0f)
            .intensity(75_000f)
            .direction(-0.35f, -0.45f, -0.82f)
            .castShadows(false)
            .build(engine, keyLightEntity)
        scene.addEntity(keyLightEntity)

        // Subtle rim light from right-back so the phone silhouette separates cleanly from the background.
        rimLightEntity = EntityManager.get().create()
        LightManager.Builder(LightManager.Type.DIRECTIONAL)
            .color(1.0f, 1.0f, 1.0f)
            .intensity(38_000f)
            .direction(0.65f, 0.35f, 0.65f)
            .castShadows(false)
            .build(engine, rimLightEntity)
        scene.addEntity(rimLightEntity)

        // Load phone_rig.glb from assets.
        assetLoader = AssetLoader(engine, UbershaderProvider(engine), EntityManager.get())
        resourceLoader = ResourceLoader(engine)
        val glbBytes = context.assets.open("models/phone_rig.glb").use { it.readBytes() }
        val buffer = ByteBuffer.allocateDirect(glbBytes.size).apply {
            put(glbBytes)
            rewind()
        }
        asset = assetLoader.createAsset(buffer)?.also { loaded ->
            resourceLoader.loadResources(loaded)
            loaded.releaseSourceData()
            scene.addEntities(loaded.entities)
        }

        screenTexture = buildScreenTexture()
        applyRigConfiguration()
        applyMonochromeCelMaterials()

        camera.lookAt(
            0.0, 0.0, 2.75,
            0.0, 0.0, 0.0,
            0.0, 1.0, 0.0,
        )

        uiHelper = UiHelper(UiHelper.ContextErrorPolicy.DONT_CHECK).apply {
            isOpaque = false
            renderCallback = object : UiHelper.RendererCallback {
                override fun onNativeWindowChanged(surface: Surface) {
                    swapChain?.let { engine.destroySwapChain(it) }
                    swapChain = engine.createSwapChain(surface)
                }

                override fun onDetachedFromSurface() {
                    swapChain?.let {
                        engine.destroySwapChain(it)
                        engine.flushAndWait()
                    }
                    swapChain = null
                }

                override fun onResized(width: Int, height: Int) {
                    view.viewport = Viewport(0, 0, width, height)
                    val aspect = width.toDouble() / height.coerceAtLeast(1).toDouble()
                    camera.setProjection(34.0, aspect, 0.1, 20.0, Camera.Fov.VERTICAL)
                }
            }
        }
    }

    fun attach(textureView: TextureView) {
        if (destroyed) return
        uiHelper.attachTo(textureView)
        attached = true
        choreographer.postFrameCallback(frameCallback)
    }

    fun updateAppearance(
        dark: Boolean,
        bodyColor: Color,
        frameColor: Color,
        bumpColor: Color,
        lensRingColor: Color,
        bezelColor: Color,
        screenBgColor: Color,
        shapeTintPrimary: Color,
        shapeTintSecondary: Color,
        shapeTintTertiary: Color,
    ) {
        if (destroyed) return
        val paletteChanged = this.bodyColor != bodyColor || this.frameColor != frameColor || this.dark != dark
        val screenChanged = this.dark != dark ||
            this.screenBgColor != screenBgColor ||
            this.shapeTintPrimary != shapeTintPrimary ||
            this.shapeTintSecondary != shapeTintSecondary ||
            this.shapeTintTertiary != shapeTintTertiary
        if (!paletteChanged && !screenChanged) return

        this.dark = dark
        this.bodyColor = bodyColor
        this.frameColor = frameColor
        this.bumpColor = bumpColor
        this.lensRingColor = lensRingColor
        this.bezelColor = bezelColor
        this.screenBgColor = screenBgColor
        this.shapeTintPrimary = shapeTintPrimary
        this.shapeTintSecondary = shapeTintSecondary
        this.shapeTintTertiary = shapeTintTertiary

        if (screenChanged) {
            val oldTex = screenTexture
            screenTexture = buildScreenTexture()
            applyMonochromeCelMaterials()
            oldTex?.let { engine.destroyTexture(it) }
        } else {
            applyMonochromeCelMaterials()
        }
    }

    private fun applyRigConfiguration() {
        val loaded = asset ?: return
        val tm = engine.transformManager
        val rm = engine.renderableManager

        fun setMorphsByName(entityName: String, weightsByName: Map<String, Float>) {
            val entity = loaded.getFirstEntityByName(entityName)
            if (entity == 0) return
            val ri = rm.getInstance(entity)
            if (ri == 0) return
            val targetNames = loaded.getMorphTargetNames(entity)
            if (targetNames.isEmpty()) return
            val arr = FloatArray(targetNames.size) { idx -> weightsByName[targetNames[idx]] ?: 0f }
            rm.setMorphWeights(ri, arr, 0)
        }

        fun setNodeTransform(entityName: String, pos: Vec3, scale: Float = 1f) {
            val entity = loaded.getFirstEntityByName(entityName)
            if (entity == 0) return
            val ti = tm.getInstance(entity)
            if (ti == 0) return
            Matrix.setIdentityM(tempMatrix, 0)
            Matrix.translateM(tempMatrix, 0, pos.x, pos.y, pos.z)
            if (scale != 1f) Matrix.scaleM(tempMatrix, 0, scale, scale, scale)
            tm.setTransform(ti, tempMatrix)
        }

        val toRemove = mutableListOf<Int>()
        for (name in rig.hiddenNodes) {
            for (e in loaded.entities) {
                val n = loaded.getName(e) ?: continue
                if (n == name || n.startsWith("${name}_")) {
                    toRemove += e
                }
            }
        }
        // 1. Apply 13 chassis & screen morph targets.
        setMorphsByName("Chassis", rig.chassisWeights)
        setMorphsByName("Screen", rig.chassisWeights)

        // 2. Hide inactive camera modules and unused lens/flash/aux slots.
        if (toRemove.isNotEmpty()) {
            scene.removeEntities(toRemove.toIntArray())
        }

        // 3. Position active camera module root on the back plane.
        setNodeTransform(rig.activeModule, rig.moduleRootGltfPos)

        // 4. Configure island or circle housing parts.
        for (part in rig.islandParts) {
            setMorphsByName(part.nodeName, part.morphWeights)
            setNodeTransform(part.nodeName, part.gltfPos)
        }
        for (part in rig.circleParts) {
            setNodeTransform(part.nodeName, part.gltfPos, part.uniformScale)
        }

        // 5. Position and scale active lens/flash/aux slots.
        for (slot in rig.activeSlots) {
            setNodeTransform(slot.nodeName, slot.gltfPos, slot.uniformScale)
        }
    }

    private fun applyMonochromeCelMaterials() {
        val loaded = asset ?: return
        val sampler = TextureSampler(
            TextureSampler.MinFilter.LINEAR_MIPMAP_LINEAR,
            TextureSampler.MagFilter.LINEAR,
            TextureSampler.WrapMode.CLAMP_TO_EDGE,
        )

        for (mi in loaded.instance.materialInstances) {
            val name = mi.name.orEmpty()
            when {
                name.contains("Screen", ignoreCase = true) -> {
                    screenTexture?.let { tex ->
                        // Mat_Screen has no texture in phone_rig.glb, so UbershaderProvider leaves
                        // baseColorIndex / emissiveIndex at -1 unless we explicitly enable UV0 (0).
                        runCatching<Unit> { mi.setParameter("baseColorIndex", 0) }
                        runCatching<Unit> { mi.setParameter("emissiveIndex", 0) }
                        runCatching<Unit> { mi.setParameter("baseColorMap", tex, sampler) }
                        runCatching<Unit> { mi.setParameter("emissiveMap", tex, sampler) }
                    }
                    // Treat Mat_Screen like a self-lit display with restrained diffuse reflection
                    // so the bright key/indirect lights don't blow light-mode pastel shapes into ACES white.
                    val screenDiffuse = if (dark) 0.35f else 0.28f
                    val screenEmissive = if (dark) 0.82f else 0.66f
                    runCatching<Unit> { mi.setParameter("baseColorFactor", screenDiffuse, screenDiffuse, screenDiffuse, 1f) }
                    runCatching<Unit> { mi.setParameter("emissiveFactor", screenEmissive, screenEmissive, screenEmissive) }
                    runCatching<Unit> { mi.setParameter("roughnessFactor", 0.88f) }
                    runCatching<Unit> { mi.setParameter("metallicFactor", 0.0f) }
                }

                name.contains("BackGlass", ignoreCase = true) -> {
                    setFlatColor(mi, bodyColor, roughness = 0.78f, metallic = 0.08f)
                }

                name.contains("Frame", ignoreCase = true) -> {
                    setFlatColor(mi, frameColor, roughness = 0.62f, metallic = 0.28f)
                }

                name.contains("BumpTop", ignoreCase = true) -> {
                    setFlatColor(mi, bumpColor, roughness = 0.80f, metallic = 0.08f)
                }

                name.contains("LensRing", ignoreCase = true) -> {
                    setFlatColor(mi, lensRingColor, roughness = 0.48f, metallic = 0.36f)
                }

                name.contains("Bezel", ignoreCase = true) -> {
                    setFlatColor(mi, bezelColor, roughness = 0.92f, metallic = 0.02f)
                }
            }
        }
    }

    private fun setFlatColor(
        mi: com.google.android.filament.MaterialInstance,
        color: Color,
        roughness: Float,
        metallic: Float,
    ) {
        val r = srgbToLinear(color.red)
        val g = srgbToLinear(color.green)
        val b = srgbToLinear(color.blue)
        runCatching<Unit> { mi.setParameter("baseColorFactor", r, g, b, 1f) }
        // Self-lit cel floor so dark finishes like Titanium Black never crush to pure black while
        // key/rim lights and specular highlights still define the 3D silhouette clearly.
        val minFloor = if (dark) 0.014f else 0.0f
        runCatching<Unit> {
            mi.setParameter(
                "emissiveFactor",
                maxOf(r * 0.55f, minFloor),
                maxOf(g * 0.55f, minFloor),
                maxOf(b * 0.55f, minFloor),
            )
        }
        runCatching<Unit> { mi.setParameter("roughnessFactor", roughness) }
        runCatching<Unit> { mi.setParameter("metallicFactor", metallic) }
        runCatching<Unit> { mi.setParameter("clearcoatFactor", 0.0f) }
    }

    private fun srgbToLinear(c: Float): Float =
        if (c <= 0.04045f) c / 12.92f else Math.pow(((c + 0.055) / 1.055), 2.4).toFloat()

    @OptIn(ExperimentalMaterial3ExpressiveApi::class)
    private fun buildScreenTexture(): Texture? {
        val texW = 512
        val texH = 1024
        val bitmap = Bitmap.createBitmap(texW, texH, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)

        // 1. Clean themed screen background.
        canvas.drawColor(screenBgColor.toArgb())

        // 2. Arbitrary-positioned M3 Expressive watermark shapes (matching E-Learning course cards).
        val expressiveSpecs = listOf(
            Triple(MaterialShapes.Cookie12Sided, RectF(-42f, 110f, 168f, 320f), shapeTintPrimary to 14f),
            Triple(MaterialShapes.SoftBurst, RectF(348f, 175f, 568f, 395f), shapeTintSecondary to -18f),
            Triple(MaterialShapes.Clover4Leaf, RectF(330f, 670f, 540f, 880f), shapeTintPrimary to 22f),
            Triple(MaterialShapes.Sunny, RectF(-55f, 700f, 175f, 930f), shapeTintTertiary to -12f),
            Triple(MaterialShapes.Cookie9Sided, RectF(180f, 855f, 340f, 1015f), shapeTintSecondary to 30f),
        )
        val shapePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
        for ((polygon, bounds, stylePair) in expressiveSpecs) {
            val (tint, rotDeg) = stylePair
            shapePaint.color = tint.toArgb()
            val path = polygon.toPath()
            val m = AndroidMatrix().apply {
                // RoundedPolygon.toPath() spans [0..1] in both axes; scale & place into bounds.
                setScale(bounds.width(), bounds.height())
                postRotate(rotDeg, bounds.width() * 0.5f, bounds.height() * 0.5f)
                postTranslate(bounds.left, bounds.top)
            }
            path.transform(m)
            canvas.drawPath(path, shapePaint)
        }

        // 3. Centered MyBicocca logo resolved with the app's active light/dark theme (not OS uiMode).
        val themedConfig = Configuration(context.resources.configuration).apply {
            uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or
                if (dark) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO
        }
        val themedContext = context.createConfigurationContext(themedConfig)
        val logoDrawable = ContextCompat.getDrawable(themedContext, R.drawable.logo_text)
            ?: ContextCompat.getDrawable(themedContext, R.drawable.logo)
        if (logoDrawable != null) {
            val logoSize = (texW * 0.54f).toInt()
            val left = (texW - logoSize) / 2
            val top = (texH - logoSize) / 2
            logoDrawable.setBounds(left, top, left + logoSize, top + logoSize)
            logoDrawable.draw(canvas)
        }

        // 4. Real DisplayCutout: classify by width so Samsung/Pixel punch-hole cameras ALWAYS render
        //    as a crisp circular hole inset below the top edge (Samsung's cutoutPath is a rectangle!).
        val cutoutPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = android.graphics.Color.BLACK
            style = Paint.Style.FILL
        }
        for (c in cutoutGeometry.fallbackRects) {
            val wPx = (c.right - c.left) * texW
            val hPx = (c.bottom - c.top) * texH
            val cx = ((c.left + c.right) * 0.5f) * texW
            when {
                // Single punch-hole camera (Samsung S/A, Pixel, OnePlus, Xiaomi, Nothing).
                wPx < texW * 0.14f -> {
                    val radius = (texW * 0.024f).coerceIn(9f, 15f)
                    val cy = (hPx * 0.58f).coerceAtLeast(radius + 14f)
                    canvas.drawCircle(cx, cy, radius, cutoutPaint)
                }

                // Dual-camera pill / Dynamic Island.
                wPx < texW * 0.34f -> {
                    val pillH = (texW * 0.046f).coerceIn(18f, 28f)
                    val pillW = (wPx * 0.85f).coerceAtLeast(pillH * 2.1f)
                    val cy = (hPx * 0.56f).coerceAtLeast(pillH * 0.5f + 12f)
                    val rect = RectF(cx - pillW / 2f, cy - pillH / 2f, cx + pillW / 2f, cy + pillH / 2f)
                    canvas.drawRoundRect(rect, pillH / 2f, pillH / 2f, cutoutPaint)
                }

                // Classic top-anchored notch.
                else -> {
                    val rect = RectF(c.left * texW, -8f, c.right * texW, hPx.coerceAtLeast(24f))
                    val r = min(rect.width(), rect.height()) * 0.42f
                    canvas.drawRoundRect(rect, r, r, cutoutPaint)
                }
            }
        }

        val texture = Texture.Builder()
            .width(texW)
            .height(texH)
            .levels(0xff)
            .sampler(Texture.Sampler.SAMPLER_2D)
            .format(Texture.InternalFormat.SRGB8_A8)
            .usage(Texture.Usage.DEFAULT or Texture.Usage.GEN_MIPMAPPABLE)
            .build(engine)
        TextureHelper.setBitmap(engine, texture, 0, bitmap)
        texture.generateMipmaps(engine)
        bitmap.recycle()
        return texture
    }

    private fun applyRootPose(pose: Phone3DPose) {
        val loaded = asset ?: return
        val tm = engine.transformManager
        val rootTi = tm.getInstance(loaded.root)
        if (rootTi == 0) return

        Matrix.setIdentityM(tempMatrix, 0)
        Matrix.translateM(tempMatrix, 0, pose.offsetX, pose.offsetY, 0f)
        Matrix.rotateM(tempMatrix, 0, pose.rollDeg, 0f, 0f, 1f)
        Matrix.rotateM(tempMatrix, 0, pose.yawDeg, 0f, 1f, 0f)
        Matrix.rotateM(tempMatrix, 0, pose.pitchDeg, 1f, 0f, 0f)
        Matrix.scaleM(tempMatrix, 0, pose.scale, pose.scale, pose.scale)
        tm.setTransform(rootTi, tempMatrix)
    }

    fun destroy() {
        if (destroyed) return
        destroyed = true
        attached = false
        choreographer.removeFrameCallback(frameCallback)
        uiHelper.detach()
        swapChain?.let { engine.destroySwapChain(it) }
        swapChain = null
        screenTexture?.let { engine.destroyTexture(it) }
        asset?.let { assetLoader.destroyAsset(it) }
        resourceLoader.destroy()
        assetLoader.destroy()
        engine.destroyEntity(keyLightEntity)
        EntityManager.get().destroy(keyLightEntity)
        engine.destroyEntity(rimLightEntity)
        EntityManager.get().destroy(rimLightEntity)
        engine.destroyIndirectLight(indirectLight)
        engine.destroyRenderer(renderer)
        engine.destroyView(view)
        engine.destroyScene(scene)
        engine.destroyCameraComponent(cameraEntity)
        EntityManager.get().destroy(cameraEntity)
        engine.destroy()
    }
}
