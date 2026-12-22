package it.attendance100.mybicocca.ui.screen.profile.component

import android.graphics.RenderEffect as AndroidRenderEffect
import android.os.Build
import android.provider.Settings
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asComposeRenderEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.unit.dp
import dev.chrisbanes.haze.HazeState
import it.attendance100.mybicocca.core.os.rememberHapticManager
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

/**
 * Composites two states of a badge face across a tiled colour-wave transition.
 *
 * At rest only [designKey] is composed and drawn. During a wave (or when [previewFromKey] and
 * [progressOverride] pin a static frame for Compose previews and the debug scrubber), both the old
 * and new faces are recorded whole into off-screen [androidx.compose.ui.graphics.layer.GraphicsLayer]s
 * — each with its own [HazeState] so blur surfaces never sample the opposite face — and composited
 * via AGSL on API 33+ or a pre-allocated [Path] mask on API 25–32.
 *
 * Switches are gated while a wave is running: [BadgeWaveDebugState.isWaveRunning] stays true until
 * the active sweep settles, and reduced-motion (`ANIMATOR_DURATION_SCALE == 0`) switches instantly.
 */
@Composable
fun <K : Any> BadgeWaveTransition(
    designKey: K,
    modifier: Modifier = Modifier,
    spec: WaveSpec = WaveSpec.Default,
    originOverride: Offset? = null,
    replayToken: Int = 0,
    incomingTintColor: (K) -> Color = { Color.White },
    paletteAccentColor: Color = Color.White,
    previewFromKey: K? = null,
    progressOverride: Float? = null,
    faceContent: @Composable (key: K, hazeState: HazeState) -> Unit,
) {
    val context = LocalContext.current
    val inspection = LocalInspectionMode.current
    val density = LocalDensity.current
    val haptics = rememberHapticManager()

    val scope = rememberCoroutineScope()
    val currentSpec by rememberUpdatedState(spec)
    val currentDesignKey by rememberUpdatedState(designKey)
    val currentReplayToken by rememberUpdatedState(replayToken)
    var settledKey by remember { mutableStateOf(designKey) }
    var activeFromKey by remember { mutableStateOf<K?>(null) }
    var activeToKey by remember { mutableStateOf<K?>(null) }
    var waveSeed by remember { mutableIntStateOf(1) }
    var lastHandledReplayToken by remember { mutableIntStateOf(replayToken) }

    val rawProgress = remember { Animatable(0f) }

    DisposableEffect(Unit) {
        onDispose {
            if (activeToKey != null) {
                BadgeWaveDebugState.setWaveRunning(false)
                haptics.stop()
            }
        }
    }

    val isPinnedPreview = previewFromKey != null && progressOverride != null

    LaunchedEffect(isPinnedPreview) {
        if (isPinnedPreview) {
            settledKey = currentDesignKey
            return@LaunchedEffect
        }
        var waveJob: Job? = null
        var gateReleasedForActiveWave = true
        snapshotFlow { currentDesignKey to currentReplayToken }.collect { (latestKey, latestReplay) ->
            val isReplay = latestReplay != lastHandledReplayToken
            if (isReplay) lastHandledReplayToken = latestReplay

            // Gate switches while the visible wave is still sweeping across the card; once the
            // crest clears the far corner (`gateReleasedForActiveWave`), settle the last frames
            // immediately if the user taps again so there is zero post-visual lock delay.
            if (waveJob?.isActive == true) {
                if (!gateReleasedForActiveWave) return@collect
                waveJob?.cancelAndJoin()
            }

            val startKey = settledKey
            if (latestKey == startKey) return@collect

            val animationsEnabled = !inspection && runCatching {
                Settings.Global.getFloat(
                    context.contentResolver,
                    Settings.Global.ANIMATOR_DURATION_SCALE,
                    1f,
                ) > 0f
            }.getOrDefault(true)

            if (!animationsEnabled) {
                settledKey = latestKey
                return@collect
            }

            val runSpec = currentSpec
            activeFromKey = startKey
            activeToKey = latestKey
            waveSeed += 31
            gateReleasedForActiveWave = false
            BadgeWaveDebugState.setWaveRunning(true)

            waveJob = scope.launch {
                try {
                    rawProgress.snapTo(0f)
                    if (runSpec.hapticsEnabled) {
                        haptics.rise(durationMillis = runSpec.durationMillis.toLong())
                    }
                    rawProgress.animateTo(
                        targetValue = 1f,
                        animationSpec = tween(
                            durationMillis = runSpec.durationMillis.coerceAtLeast(80),
                            easing = LinearEasing,
                        ),
                    ) {
                        if (!gateReleasedForActiveWave && value >= 0.75f) {
                            gateReleasedForActiveWave = true
                            BadgeWaveDebugState.setWaveRunning(false)
                            if (runSpec.hapticsEnabled) {
                                haptics.land()
                            }
                        }
                    }
                    if (!gateReleasedForActiveWave && runSpec.hapticsEnabled) {
                        haptics.land()
                    }
                } finally {
                    settledKey = latestKey
                    activeFromKey = null
                    activeToKey = null
                    gateReleasedForActiveWave = true
                    BadgeWaveDebugState.setWaveRunning(false)
                }
            }
        }
    }

    val fromKey: K? = if (isPinnedPreview) previewFromKey else activeFromKey
    val toKey: K? = if (isPinnedPreview) designKey else activeToKey
    val inWave = fromKey != null && toKey != null

    val restingHaze = remember { HazeState() }

    if (!inWave) {
        Box(modifier = modifier) {
            faceContent(settledKey, restingHaze)
        }
        return
    }

    val oldHaze = remember { HazeState() }
    val newHaze = remember { HazeState() }
    val oldLayer = rememberGraphicsLayer()
    val newLayer = rememberGraphicsLayer()

    val useAgsl = !inspection &&
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        spec.renderMode == WaveRenderMode.Auto &&
        spec.tileShape.agslShapeId >= 0

    val agslController = remember(useAgsl) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && useAgsl) {
            BadgeWaveAgslController()
        } else {
            null
        }
    }

    val canvasCache = remember { CanvasWaveCache() }
    val rimStrokePx = with(density) { 1.25.dp.toPx() }
    val rimStroke = remember(rimStrokePx) { Stroke(width = rimStrokePx, join = StrokeJoin.Round) }

    val linearProgress = (progressOverride ?: rawProgress.value).coerceIn(0f, 1f)
    val easedProgress = if (isPinnedPreview) linearProgress else spec.easing.transform(linearProgress)

    val highlightColor = when (spec.crestHighlight) {
        CrestHighlight.SpecularSheen -> Color(1f, 0.98f, 0.99f, 0.85f)
        CrestHighlight.IncomingFinishTint -> incomingTintColor(toKey).copy(alpha = 0.85f)
        CrestHighlight.PaletteAccentTint -> paletteAccentColor.copy(alpha = 0.85f)
        CrestHighlight.None -> Color.Transparent
    }

    Box(modifier = modifier) {
        // Record each face into its own off-screen GraphicsLayer before the composite Canvas runs.
        Box(
            modifier = Modifier
                .matchParentSize()
                .drawWithContent {
                    oldLayer.record {
                        this@drawWithContent.drawContent()
                    }
                },
        ) {
            faceContent(fromKey, oldHaze)
        }

        Box(
            modifier = Modifier
                .matchParentSize()
                .drawWithContent {
                    newLayer.record {
                        this@drawWithContent.drawContent()
                    }
                },
        ) {
            faceContent(toKey, newHaze)
        }

        Canvas(modifier = Modifier.matchParentSize()) {
            val w = size.width
            val h = size.height
            if (w <= 0f || h <= 0f) return@Canvas

            drawLayer(oldLayer)

            if (easedProgress <= 0.0001f) {
                newLayer.renderEffect = null
                return@Canvas
            }
            if (easedProgress >= 0.9999f) {
                newLayer.renderEffect = null
                drawLayer(newLayer)
                return@Canvas
            }

            val originPx = spec.origin.resolvePx(
                width = w,
                height = h,
                callerOverride = originOverride,
                randomSeed = waveSeed,
            )
            val activeFront = canvasCache.activeFront
            updateActiveFront(activeFront, canvasCache.stepCentersScratch, spec.steps, easedProgress)

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && agslController != null) {
                agslController.updateUniforms(
                    width = w,
                    height = h,
                    origin = originPx,
                    progress = easedProgress,
                    spec = spec,
                    activeFront = activeFront,
                    highlightColor = highlightColor,
                )
                newLayer.renderEffect = AndroidRenderEffect
                    .createRuntimeShaderEffect(agslController.shader, "newFace")
                    .asComposeRenderEffect()
                drawLayer(newLayer)
            } else {
                newLayer.renderEffect = null
                val tiles = canvasCache.tilesFor(w, h, spec.columns, spec.tileShape)
                val revealedPath = canvasCache.revealedPath.apply { rewind() }
                val rimPath = canvasCache.rimPath.apply { rewind() }
                val drawRim = spec.crestHighlight != CrestHighlight.None && spec.crestHighlightIntensity > 0.01f

                if (spec.crestReveal == CrestReveal.Fade) {
                    val buckets = canvasCache.fadeBuckets
                    for (b in buckets) b.rewind()

                    for (i in tiles.indices) {
                        val tile = tiles[i]
                        val t = computeTileProgress(
                            activeFront = activeFront,
                            tileX = tile.centerX,
                            tileY = tile.centerY,
                            ox = originPx.x,
                            oy = originPx.y,
                            width = w,
                            height = h,
                            progress = easedProgress,
                            crestWidthFraction = spec.crestWidthFraction,
                        )
                        if (t <= 0.001f) continue
                        if (t >= 0.995f) {
                            appendTransformedPolygon(revealedPath, tile, 1f, 1f, 0f, expandPx = 0.75f)
                        } else {
                            val bucketIdx = ((t * buckets.size).toInt()).coerceIn(0, buckets.lastIndex)
                            appendTransformedPolygon(buckets[bucketIdx], tile, 1f, 1f, 0f, expandPx = 0.65f)
                            if (drawRim && t in 0.12f..0.88f) {
                                appendTransformedPolygon(rimPath, tile, 1f, 1f, 0f, expandPx = 0f)
                            }
                        }
                    }

                    if (!revealedPath.isEmpty) {
                        clipPath(revealedPath) {
                            newLayer.alpha = 1f
                            drawLayer(newLayer)
                        }
                    }
                    for (b in buckets.indices) {
                        val bucketPath = buckets[b]
                        if (!bucketPath.isEmpty) {
                            val bucketAlpha = (b + 1f) / (buckets.size + 1f)
                            clipPath(bucketPath) {
                                newLayer.alpha = bucketAlpha
                                drawLayer(newLayer)
                            }
                        }
                    }
                    newLayer.alpha = 1f
                } else {
                    for (i in tiles.indices) {
                        val tile = tiles[i]
                        val t = computeTileProgress(
                            activeFront = activeFront,
                            tileX = tile.centerX,
                            tileY = tile.centerY,
                            ox = originPx.x,
                            oy = originPx.y,
                            width = w,
                            height = h,
                            progress = easedProgress,
                            crestWidthFraction = spec.crestWidthFraction,
                        )
                        if (t <= 0.001f) continue
                        if (t >= 0.999f) {
                            appendTransformedPolygon(revealedPath, tile, 1f, 1f, 0f, expandPx = 0.75f)
                            continue
                        }
                        when (spec.crestReveal) {
                            CrestReveal.ScaleFromCenter -> {
                                appendTransformedPolygon(revealedPath, tile, t, t, 0f, expandPx = 0.6f * t)
                                if (drawRim) appendTransformedPolygon(rimPath, tile, t, t, 0f, expandPx = 0f)
                            }
                            CrestReveal.FlipHorizontal -> {
                                if (t > 0.5f) {
                                    val sx = ((t - 0.5f) * 2f).coerceAtLeast(0.03f)
                                    appendTransformedPolygon(revealedPath, tile, sx, 1f, 0f, expandPx = 0.5f * sx)
                                    if (drawRim) appendTransformedPolygon(rimPath, tile, sx, 1f, 0f, expandPx = 0f)
                                }
                            }
                            CrestReveal.RotateAndScale -> {
                                val rot = (1f - t) * 0.95f
                                appendTransformedPolygon(revealedPath, tile, t, t, rot, expandPx = 0.6f * t)
                                if (drawRim) appendTransformedPolygon(rimPath, tile, t, t, rot, expandPx = 0f)
                            }
                            CrestReveal.Fade -> Unit
                        }
                    }

                    if (!revealedPath.isEmpty) {
                        clipPath(revealedPath) {
                            drawLayer(newLayer)
                        }
                    }
                }

                if (drawRim && !rimPath.isEmpty) {
                    drawPath(
                        path = rimPath,
                        color = highlightColor.copy(
                            alpha = (highlightColor.alpha * spec.crestHighlightIntensity * 0.75f).coerceIn(0f, 1f),
                        ),
                        style = rimStroke,
                    )
                }
            }
        }
    }
}

private class CanvasWaveCache {
    val revealedPath = Path()
    val rimPath = Path()
    val fadeBuckets = Array(8) { Path() }
    val activeFront = ActiveWaveFront()
    val stepCentersScratch = FloatArray(16)

    private var cachedWidth = -1f
    private var cachedHeight = -1f
    private var cachedColumns = -1f
    private var cachedShapeId = ""
    private var cachedTiles: List<TilePolygon> = emptyList()

    fun tilesFor(width: Float, height: Float, columns: Float, shape: TileShape): List<TilePolygon> {
        if (
            width == cachedWidth &&
            height == cachedHeight &&
            columns == cachedColumns &&
            shape.id == cachedShapeId
        ) {
            return cachedTiles
        }
        cachedWidth = width
        cachedHeight = height
        cachedColumns = columns
        cachedShapeId = shape.id
        cachedTiles = shape.generate(width, height, columns)
        return cachedTiles
    }
}

private fun appendTransformedPolygon(
    outPath: Path,
    tile: TilePolygon,
    scaleX: Float,
    scaleY: Float,
    rotationRad: Float,
    expandPx: Float,
) {
    val verts = tile.vertices
    val count = verts.size / 2
    if (count < 3) return
    val cx = tile.centerX
    val cy = tile.centerY
    val cosR = if (rotationRad == 0f) 1f else cos(rotationRad)
    val sinR = if (rotationRad == 0f) 0f else sin(rotationRad)

    for (i in 0 until count) {
        val dx = verts[i * 2] - cx
        val dy = verts[i * 2 + 1] - cy
        val ex: Float
        val ey: Float
        if (expandPx != 0f) {
            val len = hypot(dx, dy).coerceAtLeast(0.001f)
            ex = dx + (dx / len) * expandPx
            ey = dy + (dy / len) * expandPx
        } else {
            ex = dx
            ey = dy
        }
        val rx = (ex * cosR - ey * sinR) * scaleX
        val ry = (ex * sinR + ey * cosR) * scaleY
        val px = cx + rx
        val py = cy + ry
        if (i == 0) outPath.moveTo(px, py) else outPath.lineTo(px, py)
    }
    outPath.close()
}
