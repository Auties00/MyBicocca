package it.attendance100.mybicocca.ui.screen.onboarding.component.phone3d

import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.SurfaceTexture
import android.graphics.Typeface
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
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.graphics.PathParser as AndroidPathParser
import androidx.core.graphics.createBitmap
import androidx.core.graphics.withTranslation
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
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.LocalHardwareFinish
import it.attendance100.mybicocca.ui.component.brand.MYBICOCCA_WORDMARK_ASPECT
import it.attendance100.mybicocca.ui.component.brand.MYBICOCCA_WORDMARK_HEIGHT_FACTOR
import it.attendance100.mybicocca.ui.component.brand.drawMyBicoccaWordmarkOnCanvas
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import android.graphics.Matrix as AndroidMatrix
import android.graphics.Path as AndroidPath

private val FilamentInitialized = AtomicBoolean(false)

// Cached vector paths for @drawable/logo (41.4 x 41.4 local viewport) so 120fps screen
// transitions never inflate XML, allocate Contexts, or rasterize VectorDrawables on CPU.
private const val LOGO_VIEWPORT_SIZE = 41.4f
private const val LOGO_INNER_COLOR = 0xFF600528.toInt()
private const val LOGO_OUTER_COLOR = 0xFF9C0C35.toInt()
private const val LOGO_GAP_INCENTER_X_NORM = 11.96f / LOGO_VIEWPORT_SIZE
private const val LOGO_GAP_INCENTER_Y_NORM = 21.44f / LOGO_VIEWPORT_SIZE

/** Widest screen (short side, mm) the idle logo scales with; about the width of a large phone. */
private const val LOGO_REFERENCE_MM = 100f

/** A tablet shows more bezel than glass edge, so its front is blacker than a phone's. */
private val TABLET_BEZEL_COLOR = Color(0xFF07070A)

private val LogoInnerPath: AndroidPath by lazy {
    AndroidPathParser.createPathFromPathData(
        "M36.18,4.93l-0.03,0.21 -0.54,4.28 -17.63,9.03 -1.11,0.57 1.03,0.71 17.74,12.35 -0.08,4.33v0.11h-1.13l-0.96,-0.7 -17.9,-14.08 -0.7,-0.55 -0.42,0.79 -7.35,13.68h-2.25v-5.43l0.67,-0.94 6.98,-9.73 0.38,-0.52 -0.46,-0.45 -6.98,-6.81 -0.61,-0.59v-5.42h0.1l9.63,10.65 0.43,0.47 0.54,-0.35 16.9,-10.91 0.99,-0.69h2.77M36.3,4.18h-3.13l-1.19,0.82L15.1,15.89 5.25,5h-1.18s0,6.49 0,6.49l0.83,0.81 6.98,6.81 -6.98,9.73 -0.81,1.13v6.43h0.81s2.64,0 2.64,0l7.56,-14.08 17.9,14.08 1.18,0.86h2.12v-0.86l0.09,-4.71 -18.07,-12.58 17.99,-9.21 0.59,-4.67 0.86,-0.74 -1.46,-0.32h0Z",
    )
}

private val LogoOuterPath: AndroidPath by lazy {
    AndroidPathParser.createPathFromPathData(
        "M0,0v41.4h41.4V0H0ZM36.1,5l-8.27,12.36L10.5,5h25.6ZM35.4,36.4H12.8l15.03,-10.63 7.57,10.63ZM4.9,7l18.73,14.56 -18.73,13.94V7ZM36.3,27.3l-4.26,-5.74 4.26,-7.66v13.4Z",
    )
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
private val CachedExpressiveShapePaths: List<AndroidPath> by lazy {
    listOf(
        MaterialShapes.Cookie12Sided.toPath(),
        MaterialShapes.SoftBurst.toPath(),
        MaterialShapes.Clover4Leaf.toPath(),
        MaterialShapes.Sunny.toPath(),
        MaterialShapes.Cookie9Sided.toPath(),
    )
}

private val ExpressiveShapeBounds = listOf(
    RectF(-42f, 110f, 168f, 320f) to 14f,
    RectF(348f, 175f, 568f, 395f) to -18f,
    RectF(330f, 670f, 540f, 880f) to 22f,
    RectF(-55f, 700f, 175f, 930f) to -12f,
    RectF(180f, 855f, 340f, 1015f) to 30f,
)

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

/** Which content is rendered on the 3D phone's screen texture. */
internal enum class Phone3DScreenMode {
    /** Themed surface + M3 Expressive watermark shapes + centered logo + real DisplayCutout. */
    HomeWithShapes,
    /** Clean app surface + centered MyBicocca text-only wordmark for the Complete -> App zoom handoff. */
    WordmarkOnly,
}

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
    /**
     * When > 0, smoothly interpolates from [scale] to the exact rig-computed full-screen scale
     * where the 3D phone's screen fills the viewport 1:1 edge-to-edge.
     */
    val fullScreenZoomFraction: Float = 0f,
    /**
     * `0f` = idle screen (5 M3 shapes + `@drawable/logo` + wordmark + cutout);
     * `0f..1f` = animated screen transition (staggered shape swirl & fly-out -> 50x logo
     * fly-through -> centered wordmark on `scheme.surface`).
     */
    val screenTransitionProgress: Float = 0f,
    /**
     * How far right and down to move the whole picture, as fractions of the view's size. Unlike [offsetX] it does not
     * change the angle the model is seen from, and unlike moving the view it cuts nothing off.
     */
    val shiftX: Float = 0f,
    val shiftY: Float = 0f,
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
    screenMode: Phone3DScreenMode = Phone3DScreenMode.HomeWithShapes,
    onFirstFrameRendered: () -> Unit = {},
    /** A foldable opens from shut to its real position once drawn; false shows that position straight away. */
    unfoldAfterFirstFrame: Boolean = true,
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
    // with soft M3 Expressive watermark shapes + @drawable/logo + theme-tinted MyBicocca wordmark.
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
    val configuration = LocalConfiguration.current
    val fontScale = LocalDensity.current.fontScale
    val metrics = context.resources.displayMetrics
    val screenWidthDp = (metrics.widthPixels / metrics.density).coerceAtLeast(320f)
    val latestPoseProvider = rememberUpdatedState(poseProvider)
    val latestOnFirstFrame = rememberUpdatedState(onFirstFrameRendered)

    // Always read the real screen aspect ratio and real DisplayCutout from the running device.
    val (realAspect, cutoutGeometry) = remember(hostView) { readRealScreenMetrics(context, hostView) }
    val resolvedRig = remember(context, realAspect) {
        PhoneRigPresetCatalog.resolveForCurrentDevice(context, realAspect)
    }

    var drawn by remember(resolvedRig) { mutableStateOf(false) }
    val foldProgress = resolvedRig.fold?.let { rememberFoldProgress(it.geometry, drawn, unfoldAfterFirstFrame) }
    val latestFold = rememberUpdatedState(foldProgress)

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
            surfaceColor = scheme.surface,
            screenMode = screenMode,
            wordmarkMyColor = scheme.onSurface,
            wordmarkBicoccaColor = scheme.primary,
            screenWidthDp = screenWidthDp,
            fontScale = fontScale,
            realAspect = realAspect ?: (resolvedRig.screenWidthMm / resolvedRig.screenHeightMm),
            shapeTintPrimary = shapeTintPrimary,
            shapeTintSecondary = shapeTintSecondary,
            shapeTintTertiary = shapeTintTertiary,
            poseProvider = { latestPoseProvider.value() },
            onFirstFrameRendered = {
                drawn = true
                latestOnFirstFrame.value()
            },
            foldProvider = { latestFold.value?.hinge?.value ?: 1f },
            framingProvider = { latestFold.value?.framing?.value ?: 1f },
            framingTargetProvider = { latestFold.value?.framing?.targetValue ?: 1f },
        )
    }

    DisposableEffect(controller) {
        onDispose { controller.destroy() }
    }

    // The factory attaches the controller once, so a new controller needs a new view.
    key(controller) {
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
                    surfaceColor = scheme.surface,
                    screenMode = screenMode,
                    wordmarkMyColor = scheme.onSurface,
                    wordmarkBicoccaColor = scheme.primary,
                    shapeTintPrimary = shapeTintPrimary,
                    shapeTintSecondary = shapeTintSecondary,
                    shapeTintTertiary = shapeTintTertiary,
                )
                controller.setLandscape(configuration.orientation == Configuration.ORIENTATION_LANDSCAPE, screenWidthDp)
            },
        )
    }
}

/** Normalized cutout rectangle in screen `[0, 1]` UV coordinates (API 28–30 fallback). */
@Immutable
internal data class NormalizedCutoutRect(
    val left: Float,
    val top: Float,
    val right: Float,
    val bottom: Float,
)

/** Short side over long side of the screen being run on. */
internal fun realScreenAspect(context: Context): Float? {
    val metrics = context.resources.displayMetrics
    val short = min(metrics.widthPixels, metrics.heightPixels)
    val long = maxOf(metrics.widthPixels, metrics.heightPixels)
    return if (short > 0) short.toFloat() / long else null
}

private fun readRealScreenMetrics(
    context: Context,
    hostView: android.view.View,
): Pair<Float?, DeviceCutoutGeometry> {
    val metrics = context.resources.displayMetrics
    val rawW = metrics.widthPixels.toFloat()
    val rawH = metrics.heightPixels.toFloat()
    val portraitW = min(rawW, rawH)
    val portraitH = maxOf(rawW, rawH)
    val aspect = realScreenAspect(context)
    // A phone held sideways reports its cutout in landscape coordinates, which don't fit the upright model.
    val sidewaysPhone = rawW > rawH && context.resources.configuration.smallestScreenWidthDp < 600

    var exactPath: AndroidPath? = null
    val cutoutRects = mutableListOf<NormalizedCutoutRect>()

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && portraitW > 0f && portraitH > 0f && !sidewaysPhone) {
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
    private var surfaceColor: Color,
    private var screenMode: Phone3DScreenMode,
    private var wordmarkMyColor: Color,
    private var wordmarkBicoccaColor: Color,
    private var screenWidthDp: Float,
    private val fontScale: Float,
    private val realAspect: Float,
    private var shapeTintPrimary: Color,
    private var shapeTintSecondary: Color,
    private var shapeTintTertiary: Color,
    private val poseProvider: () -> Phone3DPose,
    private val onFirstFrameRendered: () -> Unit,
    private val foldProvider: () -> Float,
    private val framingProvider: () -> Float,
    private val framingTargetProvider: () -> Float,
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
    private var screenTexture: Texture? = null
    private var coverTexture: Texture? = null
    private var foldShown = 1f
    private var foldBox: FoldBounds? = null
    private var foldFraming: FoldFraming? = null
    private var lastCentreNanos = 0L
    // Triple-buffered bitmap ring so CPU drawing never races with Filament's async GPU upload
    // thread (prevents single-frame horizontal tears/cuts during fast 120Hz transitions).
    private val screenBitmapRing = arrayOfNulls<Bitmap>(3)
    private val screenCanvasRing = arrayOfNulls<Canvas>(3)
    private var screenRingIndex = 0
    private val tempFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val tempDrawMatrix = AndroidMatrix()
    private val tempTransformedPath = AndroidPath()
    private var lastRenderedTransition = -1f
    private var lastScreenUploadNanos = 0L
    private var closeupQualityMode = false
    private val uiHelper: UiHelper
    private val choreographer = Choreographer.getInstance()

    private var swapChain: SwapChain? = null
    private var destroyed = false
    private var landscape = false
    private var attached = false
    private var presentedFrames = 0
    private var notifiedReady = false
    private val tempMatrix = FloatArray(16)

    private val frameCallback = object : Choreographer.FrameCallback {
        override fun doFrame(frameTimeNanos: Long) {
            if (destroyed || !attached) return
            choreographer.postFrameCallback(this)
            val chain = swapChain ?: return
            if (!uiHelper.isReadyToRender) return

            val pose = poseProvider()
            if (rig.fold != null) {
                val fold = foldProvider()
                if (abs(fold - foldShown) > 0.0005f) applyFold(fold)
                centreFold(frameTimeNanos, pose)
            }
            val wantCloseupMode = pose.fullScreenZoomFraction > 0.12f
            if (wantCloseupMode != closeupQualityMode) {
                closeupQualityMode = wantCloseupMode
                // Disable heavy QHD+ SSAO & 4x MSAA passes once the flat front screen fills the
                // viewport (FXAA stays on), cutting GPU fragment fill cost by ~4x during zoom.
                view.ambientOcclusionOptions = View.AmbientOcclusionOptions().apply {
                    enabled = !wantCloseupMode
                    intensity = 0.65f
                    radius = 0.08f
                    quality = View.QualityLevel.MEDIUM
                }
                view.multiSampleAntiAliasingOptions = View.MultiSampleAntiAliasingOptions().apply {
                    enabled = !wantCloseupMode
                    sampleCount = 4
                }
            }
            val t = pose.screenTransitionProgress.coerceIn(0f, 1f)
            val isEndpoint = (t <= 0.0005f && lastRenderedTransition > 0.0005f) ||
                (t >= 0.9995f && lastRenderedTransition < 0.9995f)
            val dueForUpload = (frameTimeNanos - lastScreenUploadNanos) >= 15_500_000L
            if (abs(t - lastRenderedTransition) > 0.0005f && (isEndpoint || dueForUpload || lastRenderedTransition < 0f)) {
                updateScreenTransitionFrame(t)
                lastScreenUploadNanos = frameTimeNanos
            }
            applyRootPose(pose)
            camera.setShift(pose.shiftX.toDouble(), -pose.shiftY.toDouble())
            if (renderer.beginFrame(chain, frameTimeNanos)) {
                renderer.render(view)
                renderer.endFrame()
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

        // Load the rig this device is drawn from.
        assetLoader = AssetLoader(engine, UbershaderProvider(engine), EntityManager.get())
        resourceLoader = ResourceLoader(engine)
        val model = if (rig.fold != null) "models/foldable_rig.glb" else "models/phone_rig.glb"
        val glbBytes = context.assets.open(model).use { it.readBytes() }
        val buffer = ByteBuffer.allocateDirect(glbBytes.size).apply {
            put(glbBytes)
            rewind()
        }
        asset = assetLoader.createAsset(buffer)?.also { loaded ->
            resourceLoader.loadResources(loaded)
            loaded.releaseSourceData()
            scene.addEntities(loaded.entities)
        }

        foldShown = foldProvider()
        buildScreenTextures()
        applyRigConfiguration()
        applyFold(foldShown)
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
                    val aspect = width.toDouble() / height.coerceAtLeast(1)
                    camera.setProjection(34.0, aspect, 0.1, 20.0, Camera.Fov.VERTICAL)
                }
            }
        }
    }

    fun attach(textureView: TextureView) {
        if (destroyed) return
        uiHelper.attachTo(textureView)
        // Wrap UiHelper's SurfaceTextureListener so we only signal readiness after Filament's
        // background GPU thread finishes cold-start shader compilation and actually presents
        // completed buffers to TextureView (renderer.endFrame() is async and returns before
        // shaders compile).
        val delegate = textureView.surfaceTextureListener
        textureView.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
            override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {
                delegate?.onSurfaceTextureAvailable(surface, width, height)
            }

            override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) {
                delegate?.onSurfaceTextureSizeChanged(surface, width, height)
            }

            override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean {
                return delegate?.onSurfaceTextureDestroyed(surface) ?: true
            }

            override fun onSurfaceTextureUpdated(surface: SurfaceTexture) {
                delegate?.onSurfaceTextureUpdated(surface)
                if (!destroyed && !notifiedReady) {
                    presentedFrames++
                    if (presentedFrames >= 2) {
                        notifiedReady = true
                        onFirstFrameRendered()
                    }
                }
            }
        }
        attached = true
        choreographer.postFrameCallback(frameCallback)
    }

    fun setLandscape(landscape: Boolean, screenWidthDp: Float) {
        // Only a tablet's model turns with the device.
        if (destroyed || !rig.isTablet || landscape == this.landscape) return
        this.landscape = landscape
        this.screenWidthDp = screenWidthDp
        rebuildScreenTextures()
    }

    fun updateAppearance(
        dark: Boolean,
        bodyColor: Color,
        frameColor: Color,
        bumpColor: Color,
        lensRingColor: Color,
        bezelColor: Color,
        screenBgColor: Color,
        surfaceColor: Color,
        screenMode: Phone3DScreenMode,
        wordmarkMyColor: Color,
        wordmarkBicoccaColor: Color,
        shapeTintPrimary: Color,
        shapeTintSecondary: Color,
        shapeTintTertiary: Color,
    ) {
        if (destroyed) return
        val paletteChanged = this.bodyColor != bodyColor || this.frameColor != frameColor || this.dark != dark
        val screenChanged = this.dark != dark ||
            this.screenBgColor != screenBgColor ||
            this.surfaceColor != surfaceColor ||
            this.screenMode != screenMode ||
            this.wordmarkMyColor != wordmarkMyColor ||
            this.wordmarkBicoccaColor != wordmarkBicoccaColor ||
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
        this.surfaceColor = surfaceColor
        this.screenMode = screenMode
        this.wordmarkMyColor = wordmarkMyColor
        this.wordmarkBicoccaColor = wordmarkBicoccaColor
        this.shapeTintPrimary = shapeTintPrimary
        this.shapeTintSecondary = shapeTintSecondary
        this.shapeTintTertiary = shapeTintTertiary

        if (screenChanged) rebuildScreenTextures() else applyMonochromeCelMaterials()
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
            // A morphed tablet outgrows the asset's phone-sized bounding box.
            if (rig.isTablet) rm.setCulling(ri, false)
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
        // Apply 13 chassis & screen morph targets.
        setMorphsByName("Chassis", rig.chassisWeights)
        setMorphsByName("Screen", rig.chassisWeights)

        // Hide inactive camera modules and unused lens/flash/aux slots.
        if (toRemove.isNotEmpty()) {
            scene.removeEntities(toRemove.toIntArray())
        }

        // Position active camera module root on the back plane.
        val fold = rig.fold
        if (fold == null) {
            setNodeTransform(rig.activeModule, rig.moduleRootGltfPos)
        } else {
            for ((name, weights) in fold.morphs) setMorphsByName(name, weights)
            // Camera, cover, buttons and port ride on whichever panel carries them.
            for (mount in fold.mounts) {
                val child = loaded.getFirstEntityByName(mount.node)
                val parent = loaded.getFirstEntityByName(mount.panelNode)
                if (child == 0 || parent == 0) continue
                tm.setParent(tm.getInstance(child), tm.getInstance(parent))
                tm.setTransform(tm.getInstance(child), mount.transform.m)
                if (mount.weights.isNotEmpty()) setMorphsByName(mount.node, mount.weights)
            }
            // Folded and morphed parts leave the bounding boxes they were exported with.
            for (e in loaded.entities) {
                val ri = rm.getInstance(e)
                if (ri != 0) rm.setCulling(ri, false)
            }
        }

        // Configure island or circle housing parts.
        for ((nodeName, gltfPos, morphWeights) in rig.islandParts) {
            setMorphsByName(nodeName, morphWeights)
            setNodeTransform(nodeName, gltfPos)
        }
        for ((nodeName, gltfPos, uniformScale) in rig.circleParts) {
            setNodeTransform(nodeName, gltfPos, uniformScale)
        }

        // Position and scale active lens/flash/aux slots.
        for ((nodeName, gltfPos, uniformScale) in rig.activeSlots) {
            setNodeTransform(nodeName, gltfPos, uniformScale)
        }
    }

    /** Moves the panels and spines to [progress] (0 shut, 1 flat). */
    private fun applyFold(progress: Float) {
        foldShown = progress
        val geometry = rig.fold?.geometry ?: return
        val loaded = asset ?: return
        val tm = engine.transformManager
        val rm = engine.renderableManager

        fun place(name: String, transform: Mat4) {
            val entity = loaded.getFirstEntityByName(name)
            val ti = if (entity == 0) 0 else tm.getInstance(entity)
            if (ti != 0) tm.setTransform(ti, transform.m)
        }

        val box = geometry.bounds(progress)
        foldBox = box
        place("FoldRoot", geometry.rootTransform(progress, foldFraming?.centre ?: box.centre))
        geometry.panelTransforms(progress).forEachIndexed { i, transform -> place(geometry.panelNames[i], transform) }
        for (spine in geometry.spines(progress)) {
            place(spine.node, spine.transform)
            val entity = loaded.getFirstEntityByName(spine.node)
            val ri = if (entity == 0) 0 else rm.getInstance(entity)
            if (ri == 0 || spine.weights.isEmpty()) continue
            val targets = loaded.getMorphTargetNames(entity)
            rm.setMorphWeights(ri, FloatArray(targets.size) { spine.weights[targets[it]] ?: 0f }, 0)
        }
    }

    /** Keeps the folding device framed, never far enough off to leave the view sideways. */
    private fun centreFold(frameTimeNanos: Long, pose: Phone3DPose) {
        val geometry = rig.fold?.geometry ?: return
        val box = foldBox ?: return
        val loaded = asset ?: return
        val seconds = ((frameTimeNanos - lastCentreNanos) / 1_000_000_000f).coerceIn(0f, 1f / 30f)
        lastCentreNanos = frameTimeNanos
        val viewAspect = view.viewport.width.toFloat() / view.viewport.height.coerceAtLeast(1)
        val liveFit = rig.fitScale(landscape, viewAspect, foldShown)
        val framing = foldFraming ?: FoldFraming(box.centre, liveFit).also { foldFraming = it }
        // The zoom aims at points measured from the true middle.
        if (pose.fullScreenZoomFraction > 0f) {
            framing.snapTo(box.centre, liveFit)
        } else {
            val target = framingTargetProvider()
            val endFit = rig.fitScale(landscape, viewAspect, target)
            framing.step(framingProvider(), target, geometry.bounds(target).centre, endFit, seconds)
        }

        val entity = loaded.getFirstEntityByName("FoldRoot")
        val instance = if (entity == 0) 0 else engine.transformManager.getInstance(entity)
        if (instance != 0) {
            val transform = geometry.rootTransform(foldShown, framing.centre)
            engine.transformManager.setTransform(instance, transform.m)
        }
    }
    private fun applyMonochromeCelMaterials() {
        val loaded = asset ?: return
        val sampler = TextureSampler(
            TextureSampler.MinFilter.LINEAR_MIPMAP_LINEAR,
            TextureSampler.MagFilter.LINEAR,
            TextureSampler.WrapMode.CLAMP_TO_EDGE,
        )

        // A light-fronted device shows its real finish all over instead of the theme's monochrome.
        val finish = rig.finish
        val backColor = finish ?: bodyColor
        val railColor = finish?.let { lerp(it, Color.Black, 0.12f) } ?: frameColor
        val plateColor = finish ?: bumpColor
        val ringColor = finish?.let { lerp(it, Color.Black, 0.22f) } ?: lensRingColor
        val frontColor = finish ?: if (rig.isTablet) TABLET_BEZEL_COLOR else bezelColor

        for (mi in loaded.instance.materialInstances) {
            val name = mi.name
            when {
                name.contains("Screen", ignoreCase = true) -> {
                    val screen = if (name.contains("Cover", ignoreCase = true)) coverTexture else screenTexture
                    screen?.let { tex ->
                        // Mat_Screen has no texture in phone_rig.glb, so UbershaderProvider leaves
                        // baseColorIndex / emissiveIndex at -1 unless we explicitly enable UV0 (0).
                        runCatching<Unit> { mi.setParameter("baseColorIndex", 0) }
                        runCatching<Unit> { mi.setParameter("emissiveIndex", 0) }
                        runCatching<Unit> { mi.setParameter("baseColorMap", tex, sampler) }
                        runCatching<Unit> { mi.setParameter("emissiveMap", tex, sampler) }
                    }
                    // Treat Mat_Screen like a self-lit display with restrained diffuse reflection
                    // so the bright key/indirect lights don't blow light-mode pastel shapes into ACES white.
                    val t = lastRenderedTransition.coerceIn(0f, 1f)
                    val baseDiffuse = if (dark) 0.35f else 0.28f
                    val screenDiffuse = baseDiffuse + (0.18f - baseDiffuse) * t
                    val baseEmissive = if (dark) 0.82f else 0.66f
                    val targetEmissive = if (dark) 0.90f else 1.12f
                    val screenEmissive = baseEmissive + (targetEmissive - baseEmissive) * t
                    runCatching<Unit> { mi.setParameter("baseColorFactor", screenDiffuse, screenDiffuse, screenDiffuse, 1f) }
                    runCatching<Unit> { mi.setParameter("emissiveFactor", screenEmissive, screenEmissive, screenEmissive) }
                    runCatching<Unit> { mi.setParameter("roughnessFactor", 0.88f) }
                    runCatching<Unit> { mi.setParameter("metallicFactor", 0.0f) }
                }

                name.contains("BackGlass", ignoreCase = true) -> {
                    setFlatColor(mi, backColor, roughness = 0.78f, metallic = 0.08f)
                }

                name.contains("Frame", ignoreCase = true) -> {
                    setFlatColor(mi, railColor, roughness = 0.62f, metallic = 0.28f)
                }

                name.contains("BumpTop", ignoreCase = true) -> {
                    setFlatColor(mi, plateColor, roughness = 0.80f, metallic = 0.08f)
                }

                name.contains("LensRing", ignoreCase = true) -> {
                    setFlatColor(mi, ringColor, roughness = 0.48f, metallic = 0.36f)
                }

                name.contains("Bezel", ignoreCase = true) -> {
                    setFlatColor(mi, frontColor, roughness = 0.92f, metallic = 0.02f)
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
        if (c <= 0.04045f) c / 12.92f else ((c + 0.055) / 1.055).pow(2.4).toFloat()

    private fun smoothStep(edge0: Float, edge1: Float, x: Float): Float {
        val u = ((x - edge0) / (edge1 - edge0)).coerceIn(0f, 1f)
        return u * u * (3f - 2f * u)
    }

    private fun nextScreenBuffer(texW: Int, texH: Int): Pair<Bitmap, Canvas> {
        val slot = screenRingIndex % screenBitmapRing.size
        screenRingIndex++
        val existing = screenBitmapRing[slot]
        val bitmap = if (existing != null && !existing.isRecycled && existing.width == texW && existing.height == texH) {
            existing
        } else {
            createBitmap(texW, texH).also {
                screenBitmapRing[slot] = it
                screenCanvasRing[slot] = Canvas(it)
            }
        }
        val canvas = screenCanvasRing[slot] ?: Canvas(bitmap).also { screenCanvasRing[slot] = it }
        return bitmap to canvas
    }

    /** The display the user is looking at, which is the one the handoff animates. */
    private fun transitionOnCover(): Boolean = rig.fold?.geometry?.showsCover(foldShown) == true

    /** Draws the inner screen, or a foldable's cover, turned the way its mesh expects. */
    private fun renderScreen(onCover: Boolean, t: Float): Bitmap {
        val cover = rig.fold?.geometry?.cover?.screen?.takeIf { onCover }
        val (texW, texH) = rig.coverCanvasSize().takeIf { onCover } ?: rig.screenCanvasSize(landscape)
        val (bitmap, canvas) = nextScreenBuffer(texW, texH)
        val shortMm = cover?.let { min(it.width, it.height) } ?: min(rig.screenWidthMm, rig.screenHeightMm)
        drawScreenContents(canvas, texW, texH, t, logoFit = min(1f, LOGO_REFERENCE_MM / shortMm))
        if (cover != null) clearOutsideCorners(canvas, texW, texH, cover.radius * texW / cover.width)
        return when {
            cover != null -> bitmap
            rig.fold?.geometry?.flip == true -> turnCounterClockwise(bitmap)
            rig.sidewaysRollDeg(landscape) != 0f -> turnClockwise(bitmap)
            else -> bitmap
        }
    }

    /** The cover's display is rounded but its mesh is not; its material masks out transparent pixels. */
    private fun clearOutsideCorners(canvas: Canvas, texW: Int, texH: Int, radius: Float) {
        tempTransformedPath.reset()
        tempTransformedPath.addRoundRect(0f, 0f, texW.toFloat(), texH.toFloat(), radius, radius, AndroidPath.Direction.CW)
        tempTransformedPath.addRect(0f, 0f, texW.toFloat(), texH.toFloat(), AndroidPath.Direction.CCW)
        tempFillPaint.xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR)
        canvas.drawPath(tempTransformedPath, tempFillPaint)
        tempFillPaint.xfermode = null
    }

    private fun updateScreenTransitionFrame(t: Float) {
        val onCover = transitionOnCover()
        val tex = (if (onCover) coverTexture else screenTexture) ?: return
        TextureHelper.setBitmap(engine, tex, 0, renderScreen(onCover, t))
        lastRenderedTransition = t
        applyScreenMaterialBlend(t)
    }

    private fun applyScreenMaterialBlend(t: Float) {
        val loaded = asset ?: return
        val baseDiffuse = if (dark) 0.35f else 0.28f
        val screenDiffuse = baseDiffuse + (0.18f - baseDiffuse) * t
        val baseEmissive = if (dark) 0.82f else 0.66f
        val targetEmissive = if (dark) 0.90f else 1.12f
        val screenEmissive = baseEmissive + (targetEmissive - baseEmissive) * t
        for (mi in loaded.instance.materialInstances) {
            if (mi.name.orEmpty().contains("Screen", ignoreCase = true)) {
                runCatching<Unit> { mi.setParameter("baseColorFactor", screenDiffuse, screenDiffuse, screenDiffuse, 1f) }
                runCatching<Unit> { mi.setParameter("emissiveFactor", screenEmissive, screenEmissive, screenEmissive) }
            }
        }
    }

    @OptIn(ExperimentalMaterial3ExpressiveApi::class)
    private fun drawScreenContents(canvas: Canvas, texW: Int, texH: Int, t: Float, logoFit: Float) {
        val cxScreen = texW * 0.5f
        val cyScreen = texH * 0.5f
        val minDim = min(texW, texH).toFloat()

        // Background smoothly transitions from idle screenBgColor to exact scheme.surface.
        val bgBlend = smoothStep(0.48f, 0.92f, t)
        canvas.drawColor(lerp(screenBgColor, surfaceColor, bgBlend).toArgb())

        // Five M3 Expressive watermark shapes: rotate smoothly around the center logo for 1.3s
        //    (t = 0.00..0.34 of the 3.82s active phase), then continue rotating while staggering
        //    radially outward & growing toward the camera until clipped off the 3D screen.
        val shapeTints = intArrayOf(
            shapeTintPrimary.toArgb(),
            shapeTintSecondary.toArgb(),
            shapeTintPrimary.toArgb(),
            shapeTintTertiary.toArgb(),
            shapeTintSecondary.toArgb(),
        )
        // Smooth ease-in angular spin so the orbit starts gently from rest and accelerates cleanly.
        val spinT = (t * t) / (t * t + (1f - t) * 0.35f).coerceAtLeast(0.0001f)
        val orbitDeg = spinT * 260f
        val orbitRad = Math.toRadians(orbitDeg.toDouble()).toFloat()
        val cosOrb = cos(orbitRad)
        val sinOrb = sin(orbitRad)
        val shapePaths = CachedExpressiveShapePaths

        for (index in ExpressiveShapeBounds.indices) {
            val flyStartT = 0.34f + index * 0.042f
            val local = ((t - flyStartT) / 0.17f).coerceIn(0f, 1f)
            if (local >= 1f) continue
            val eased = local * local * local
            val (designBounds, baseRotDeg) = ExpressiveShapeBounds[index]
            val bounds = placeOnCanvas(designBounds, texW, texH)
            tempFillPaint.color = shapeTints[index]
            tempFillPaint.alpha = (shapeTints[index] ushr 24) and 0xFF

            val dx0 = bounds.centerX() - cxScreen
            val dy0 = bounds.centerY() - cyScreen
            val rdx = dx0 * cosOrb - dy0 * sinOrb
            val rdy = dx0 * sinOrb + dy0 * cosOrb
            val outwardMul = 1f + eased * 4.4f
            val shapeScale = 1f + eased * 4.0f
            val targetCx = cxScreen + rdx * outwardMul
            val targetCy = cyScreen + rdy * outwardMul
            val w = bounds.width() * shapeScale
            val h = bounds.height() * shapeScale

            tempDrawMatrix.reset()
            tempDrawMatrix.setScale(w, h)
            tempDrawMatrix.postRotate(baseRotDeg + orbitDeg * 0.65f, w * 0.5f, h * 0.5f)
            tempDrawMatrix.postTranslate(targetCx - w * 0.5f, targetCy - h * 0.5f)
            tempTransformedPath.set(shapePaths[index])
            tempTransformedPath.transform(tempDrawMatrix)
            canvas.drawPath(tempTransformedPath, tempFillPaint)
        }

        // Theme-tinted geometric MyBicocca wordmark (drawn UNDER the logo symbol so the symbol
        //    stays in front as we fly through its open left triangle): starts right below the logo
        //    with the exact same width as the visible logo square, then smoothly glides to exact
        //    screen center & 34.sp landing size to match MyBicoccaWordmark 1:1.
        // A share of the screen on phones; on wider screens it stops growing with them.
        val visibleSquareW = minDim * 0.28f * logoFit
        val logoCenterY = texH * 0.465f
        val wordT = smoothStep(0.56f, 0.96f, t)
        val idleWordY = logoCenterY + visibleSquareW * 0.5f + visibleSquareW * 0.18f
        val curWordY = idleWordY + (cyScreen - idleWordY) * wordT
        val idleWordW = visibleSquareW
        val trueShape = rig.isTablet || rig.fold != null
        // The zoom fills the view's height with this screen, so that height sets its size, not the window's width.
        val viewHeightDp = view.viewport.height / context.resources.displayMetrics.density
        val texPxPerDp = when {
            viewHeightDp <= 0f -> texW / screenWidthDp
            trueShape -> texH / viewHeightDp
            else -> texW / (viewHeightDp * realAspect)
        }
        val targetWordW = (34f * fontScale * MYBICOCCA_WORDMARK_HEIGHT_FACTOR * MYBICOCCA_WORDMARK_ASPECT) * texPxPerDp
        val curWordW = idleWordW + (targetWordW - idleWordW) * wordT
        val verticalAspectScale = if (trueShape) 1f else (texH.toFloat() / texW.toFloat()) * realAspect
        drawMyBicoccaWordmarkOnCanvas(
            canvas = canvas,
            centerX = cxScreen,
            centerY = curWordY,
            widthPx = curWordW,
            myColor = wordmarkMyColor.toArgb(),
            bicoccaColor = wordmarkBicoccaColor.toArgb(),
            verticalAspectScale = verticalAspectScale,
        )

        // @drawable/logo drawn ABOVE the wordmark using cached vector paths:
        //    scales purely around the open left triangle's incenter (no artificial sideways shift)
        //    from 1x -> 22x with a slow cubic start so every red stroke clears the screen edges
        //    smoothly without taxing Skia's CPU software path rasterizer.
        val logoT = ((t - 0.52f) / 0.44f).coerceIn(0f, 1f)
        if (logoT < 1f) {
            val logoLeft = cxScreen - visibleSquareW * 0.5f
            val logoTop = logoCenterY - visibleSquareW * 0.5f
            val pivotX = logoLeft + visibleSquareW * LOGO_GAP_INCENTER_X_NORM
            val pivotY = logoTop + visibleSquareW * LOGO_GAP_INCENTER_Y_NORM
            // A smaller logo has to grow further to clear the screen.
            val logoScale = (22f / logoFit).pow(logoT * logoT * logoT)
            val alphaInt = ((1f - ((logoT - 0.80f) / 0.20f).coerceIn(0f, 1f)) * 255f)
                .toInt()
                .coerceIn(0, 255)
            val pathScale = visibleSquareW / LOGO_VIEWPORT_SIZE

            canvas.save()
            canvas.scale(logoScale, logoScale, pivotX, pivotY)
            canvas.translate(logoLeft, logoTop)
            canvas.scale(pathScale, pathScale)
            tempFillPaint.color = LOGO_INNER_COLOR
            tempFillPaint.alpha = alphaInt
            canvas.drawPath(LogoInnerPath, tempFillPaint)
            tempFillPaint.color = LOGO_OUTER_COLOR
            tempFillPaint.alpha = alphaInt
            canvas.drawPath(LogoOuterPath, tempFillPaint)
            canvas.restore()
        }

        // Real DisplayCutout (fades cleanly out as the fly-through transition begins).
        val cutoutAlpha = ((1f - t / 0.22f).coerceIn(0f, 1f) * 255f).toInt()
        if (cutoutAlpha > 0) {
            val cutoutPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = android.graphics.Color.argb(cutoutAlpha, 0, 0, 0)
                style = Paint.Style.FILL
            }
            for ((left, top, right, bottom) in if (trueShape) emptyList() else cutoutGeometry.fallbackRects) {
                val wPx = (right - left) * texW
                val hPx = (bottom - top) * texH
                val cx = ((left + right) * 0.5f) * texW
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
                        val rect = RectF(left * texW, -8f, right * texW, hPx.coerceAtLeast(24f))
                        val r = min(rect.width(), rect.height()) * 0.42f
                        canvas.drawRoundRect(rect, r, r, cutoutPaint)
                    }
                }
            }
        }
    }

    private fun buildScreenTextures() {
        screenTexture = buildScreenTexture(onCover = false)
        coverTexture = if (rig.fold?.geometry?.cover != null) buildScreenTexture(onCover = true) else null
    }

    private fun rebuildScreenTextures() {
        val old = listOfNotNull(screenTexture, coverTexture)
        buildScreenTextures()
        applyMonochromeCelMaterials()
        old.forEach { engine.destroyTexture(it) }
    }

    private fun buildScreenTexture(onCover: Boolean): Texture {
        val initialT = lastRenderedTransition.coerceIn(0f, 1f)
        val upload = renderScreen(onCover, if (onCover == transitionOnCover()) initialT else 0f)
        lastRenderedTransition = initialT

        val texture = Texture.Builder()
            .width(upload.width)
            .height(upload.height)
            .levels(1)
            .sampler(Texture.Sampler.SAMPLER_2D)
            .format(Texture.InternalFormat.SRGB8_A8)
            .usage(Texture.Usage.DEFAULT)
            .build(engine)
        TextureHelper.setBitmap(engine, texture, 0, upload)
        return texture
    }

    private fun applyRootPose(pose: Phone3DPose) {
        val loaded = asset ?: return
        val tm = engine.transformManager
        val rootTi = tm.getInstance(loaded.root)
        if (rootTi == 0) return

        val viewAspect = view.viewport.width.toFloat() / view.viewport.height.coerceAtLeast(1)
        val baseScale = pose.scale * (foldFraming?.fit ?: rig.fitScale(landscape, viewAspect, foldShown))
        val geometry = rig.fold?.geometry
        val effectiveScale = if (pose.fullScreenZoomFraction > 0f) {
            // Exact scale where the 3D Screen mesh fills the vertical FOV (34° at z = 2.75) 1:1.
            // A flip's cover is far shorter than any phone screen.
            val screenHeightWorld = (rig.zoomScreenHeightMm(landscape, foldShown) / RIG_UNIT_MM)
                .coerceAtLeast(if (geometry == null) 0.8f else 0.2f)
            val screenZWorld = geometry?.let { it.bounds(foldShown).depth * 0.5f } ?: ((rig.depthMm * 0.5f) / RIG_UNIT_MM)
            val fullScreenScale = (0.61146f * 2.75f) / (screenHeightWorld + 0.61146f * screenZWorld)
            baseScale + (fullScreenScale - baseScale) * pose.fullScreenZoomFraction.coerceIn(0f, 1f)
        } else {
            baseScale
        }

        // The cover display is off the shut device's middle, so the zoom has to travel to it.
        val zoomTarget = geometry
            ?.takeIf { pose.fullScreenZoomFraction > 0f && it.showsCover(foldShown) }
            ?.coverCenter(foldShown)
        val toTarget = effectiveScale * pose.fullScreenZoomFraction.coerceIn(0f, 1f)

        Matrix.setIdentityM(tempMatrix, 0)
        Matrix.translateM(
            tempMatrix,
            0,
            pose.offsetX - (zoomTarget?.x ?: 0f) * toTarget,
            pose.offsetY - (zoomTarget?.y ?: 0f) * toTarget,
            0f,
        )
        Matrix.rotateM(tempMatrix, 0, pose.rollDeg, 0f, 0f, 1f)
        Matrix.rotateM(tempMatrix, 0, pose.yawDeg, 0f, 1f, 0f)
        Matrix.rotateM(tempMatrix, 0, pose.pitchDeg, 1f, 0f, 0f)
        Matrix.scaleM(tempMatrix, 0, effectiveScale, effectiveScale, effectiveScale)
        val sideways = rig.sidewaysRollDeg(landscape)
        if (sideways != 0f) Matrix.rotateM(tempMatrix, 0, sideways, 0f, 0f, 1f)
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
        coverTexture?.let { engine.destroyTexture(it) }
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
        for (i in screenBitmapRing.indices) {
            screenBitmapRing[i]?.recycle()
            screenBitmapRing[i] = null
            screenCanvasRing[i] = null
        }
    }
}

@Preview(name = "FilamentPhone3DView · Light", showBackground = true, widthDp = 390, heightDp = 640)
@Composable
private fun FilamentPhone3DViewLightPreview() {
    BicoccaTheme(dark = false) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.surface),
            contentAlignment = Alignment.Center,
        ) {
            FilamentPhone3DView(
                poseProvider = { Phone3DPose() },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(520.dp),
            )
        }
    }
}

@Preview(name = "FilamentPhone3DView · Dark", showBackground = true, widthDp = 390, heightDp = 640, uiMode = Configuration.UI_MODE_NIGHT_YES)
@Composable
private fun FilamentPhone3DViewDarkPreview() {
    BicoccaTheme(dark = true) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.surface),
            contentAlignment = Alignment.Center,
        ) {
            FilamentPhone3DView(
                poseProvider = { Phone3DPose() },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(520.dp),
            )
        }
    }
}
