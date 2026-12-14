package it.attendance100.mybicocca.ui.screen.onboarding.component.phone3d

import androidx.annotation.DrawableRes
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import android.content.res.Configuration
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.center
import androidx.compose.ui.layout.findRootCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.IntOffset
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.ProvideHapticManager
import it.attendance100.mybicocca.ui.theme.BicoccaTheme
import it.attendance100.mybicocca.ui.theme.PreviewBgDark
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Nfc
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.exam.ExamGrade
import it.attendance100.mybicocca.ui.component.exam.ExamGradeBadge
import it.attendance100.mybicocca.ui.screen.onboarding.component.rememberOnboardingFloatMotion
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component.CoffeecAppFobArt
import kotlin.coroutines.coroutineContext
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/** The orbit's radius against the model's longer half, and its least width against the model's half width. */
private const val ORBIT_REACH = 1.18f
private const val ORBIT_SIDE = 1.45f
private const val ORBIT_MIN_DP = 112f

/** How far to the right a sideways entrance starts, against how far below. */
private const val ENTRANCE_SLANT = 1f

/** A pause between animations that stretches and shrinks with them under the system's animator scale. */
internal suspend fun scaledDelay(millis: Long) {
    delay((millis * (coroutineContext[MotionDurationScale]?.scaleFactor ?: 1f)).toLong())
}

private data class GlobeOrbitSpec(
    val id: String,
    /** Latitude on the orbital sphere in degrees (`-54°..+54°`): higher latitudes orbit closer to the vertical axis. */
    val latitudeDeg: Float,
    /** Starting longitude angle around the vertical axis in degrees. */
    val startLongitudeDeg: Float,
    /** Subtle tilt of this item's latitude ring in degrees for organic 3D motion. */
    val ringTiltDeg: Float,
    /** Integer orbit direction (`+1f` or `-1f`) so every item loops 100% seamlessly at `2π`. */
    val direction: Float,
    /** Sequential emergence order `0..N-1` so items fly out of the screen one at a time. */
    val orderIndex: Int,
    val content: @Composable () -> Unit,
)

private data class ProjectedOrbitItem(
    val spec: GlobeOrbitSpec,
    val xDp: Float,
    val yDp: Float,
    val zNorm: Float,
    val localBurst: Float,
)

/**
 * Welcome 3D hero:
 * 1. The parametric 3D phone starts lying nearly flat on the "floor" (`pitch = -76°`) and smoothly
 *    lifts up to ~70° upright (`pitch = -20°`).
 * 2. Onboarding category drawables (1–2 per step: Esse3, E-Learning, Mensa, Affluences, CoffeecApp,
 *    Protection) fly out of the phone's screen into a steady multi-inclination 3D globe orbit,
 *    passing both behind and in front of the transparent Filament phone.
 * 3. Both the 3D phone and globe react gently to the device gyroscope, while orbiting items counter-
 *    rotate to stay level with gravity as the user tilts their phone.
 *
 * Set [reverseForComplete] = true to play the reverse choreography (orbiting items flying back
 * into the phone).
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun WelcomePhone3DHero(
    modifier: Modifier = Modifier,
    reverseForComplete: Boolean = false,
    completeGatherProgressProvider: () -> Float = { 0f },
    completeZoomProgressProvider: () -> Float = { 0f },
    idleScaleFactor: Float = 1f,
    idleOffsetY: Float = 0f,
    /**
     * Brings the model in by sliding its whole view up from below the screen, from the lower right when the screen
     * is sideways. For a hero that is one column of the page, where a model moving inside the view would be cut off
     * at the column's edge.
     */
    riseFromBottomEdge: Boolean = false,
    /**
     * Where the hero rests when its view is larger than that, in the view's pixels, so the zoom has the whole screen to
     * grow into. The model and its orbit are sized and placed for this area, and the zoom brings them to the middle.
     */
    idleStage: Rect? = null,
    fadeInOnReady: Boolean = reverseForComplete,
    onPhoneReady: () -> Unit = {},
) {
    val scheme = MaterialTheme.colorScheme
    val inspection = LocalInspectionMode.current
    val motion = rememberOnboardingFloatMotion()
    val context = LocalContext.current
    val configuration = LocalConfiguration.current
    // The model the view will draw, to size the orbit and the sway from.
    val drawnRig = remember(context, inspection, configuration) {
        if (inspection) {
            null
        } else {
            PhoneRigPresetCatalog.resolveForCurrentDevice(context, realScreenAspect(context))
        }
    }
    val landscape = configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
    val drawnFold = drawnRig?.fold?.let {
        restingFold(it.geometry.flip, configuration.smallestScreenWidthDp >= 600)
    } ?: 1f
    val sway = drawnRig?.swayAmount(landscape, drawnFold) ?: 1f
    val sidewaysFold = drawnRig?.fold?.geometry?.flip == false

    // Gate the entire entrance choreography until Filament has actually rendered its first frames,
    // so cold-start shader compilation never causes the phone to pop in mid-animation.
    var phoneReady by remember(inspection) { mutableStateOf(inspection) }
    LaunchedEffect(phoneReady) {
        if (phoneReady) onPhoneReady()
    }

    // Stage 1: lift up from bottom-right (lying flat, back face up -> upright, back face facing camera).
    val liftAnim = remember(reverseForComplete) {
        Animatable(if (inspection || reverseForComplete) 1f else 0f)
    }
    // Stage 2: independent 180° yaw turn from back-facing to final screen-facing pose (starts at 70% of lift).
    val turnAnim = remember(reverseForComplete) {
        Animatable(if (inspection || reverseForComplete) 1f else 0f)
    }
    val burstAnim = remember(reverseForComplete) {
        Animatable(if (inspection || reverseForComplete) 1f else 0f)
    }
    // While the elements emerge, the phone shrinks ~15% in place (1.0 -> 0.85).
    val settleScaleAnim = remember(reverseForComplete) {
        Animatable(if (inspection || reverseForComplete) 0.85f else 1f)
    }

    // Idle sway and tilt, held back until a sideways fold has finished opening.
    val swayInAnim = remember(reverseForComplete, sidewaysFold) {
        Animatable(if (inspection || reverseForComplete || !sidewaysFold) 1f else 0f)
    }

    LaunchedEffect(inspection, reverseForComplete, phoneReady) {
        if (inspection || !phoneReady || reverseForComplete) return@LaunchedEffect
        liftAnim.snapTo(0f)
        turnAnim.snapTo(0f)
        burstAnim.snapTo(0f)
        settleScaleAnim.snapTo(1f)
        if (sidewaysFold) swayInAnim.snapTo(0f)
        // Anchor the choreography clock on the next clean VSync after phoneReady flips true,
        // so the very first visible frame starts at lift = 0f with zero skipped flip.
        withFrameNanos {}
        // Lift from bottom-right with back face upwards -> upright back-facing.
        val liftDurationMs = 900
        launch {
            liftAnim.animateTo(
                targetValue = 1f,
                animationSpec = tween(durationMillis = liftDurationMs, easing = FastOutSlowInEasing),
            )
        }
        // Start Stage 2 (yaw turn to front) once Stage 1 reaches 60%.
        scaledDelay((liftDurationMs * 0.60f).toLong())
        launch {
            turnAnim.animateTo(
                targetValue = 1f,
                animationSpec = tween(durationMillis = 850, easing = FastOutSlowInEasing),
            )
        }
        val turnStartMs = (liftDurationMs * 0.60f).toLong()
        if (sidewaysFold) {
            // The half that stays put has to hold still while it opens, so the settle comes early.
            launch {
                scaledDelay(FOLD_GLIDE_START_MS - turnStartMs)
                settleScaleAnim.animateTo(0.85f, tween(FOLD_GLIDE_MS, easing = FastOutSlowInEasing))
            }
            launch {
                scaledDelay(FOLD_OPENED_MS - turnStartMs)
                swayInAnim.animateTo(1f, tween(900, easing = FastOutSlowInEasing))
            }
        }
        // Launch orbiting items sequentially once the screen has swung around to face the viewer.
        scaledDelay(520L)
        launch {
            burstAnim.animateTo(
                targetValue = 1f,
                animationSpec = tween(durationMillis = 2_100, easing = LinearEasing),
            )
        }
        // Gently shrink the phone 15% in place while the elements are still coming out.
        if (!sidewaysFold) {
            scaledDelay(500L)
            settleScaleAnim.animateTo(
                targetValue = 0.85f,
                animationSpec = tween(durationMillis = 2_200, easing = FastOutSlowInEasing),
            )
        }
    }

    val orbitAngleRad by if (inspection) {
        remember { mutableFloatStateOf(0.4f) }
    } else {
        rememberInfiniteTransition(label = "welcome_globe_orbit").animateFloat(
            initialValue = 0f,
            targetValue = (2.0 * PI).toFloat(),
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 16_000, easing = LinearEasing),
                repeatMode = RepeatMode.Restart,
            ),
            label = "welcome_globe_angle",
        )
    }

    // 15 items spread evenly across high, mid, and equatorial latitudes (-54°..+54°).
    // Higher |latitude| naturally orbits closer to the vertical axis (r_horiz = R * cos(lat)).
    val orbitItems = remember(scheme.primaryContainer, scheme.secondaryContainer, scheme.tertiaryContainer) {
        listOf(
            GlobeOrbitSpec("esse3_30l", latitudeDeg = 48f, startLongitudeDeg = 12f, ringTiltDeg = 8f, direction = 1f, orderIndex = 0) {
                ExamGradeBadge(
                    grade = ExamGrade.Numeric(31),
                    size = 44.dp,
                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.ExtraBold),
                )
            },
            GlobeOrbitSpec("mensa_pasta", latitudeDeg = -16f, startLongitudeDeg = 84f, ringTiltDeg = -10f, direction = 1f, orderIndex = 1) {
                OrbitDrawableIcon(R.drawable.mensa_art_pasta_tomato, 46.dp)
            },
            GlobeOrbitSpec("elearning_play", latitudeDeg = 22f, startLongitudeDeg = 156f, ringTiltDeg = 10f, direction = 1f, orderIndex = 2) {
                OrbitShapeBadge(
                    icon = Icons.Rounded.PlayArrow,
                    shape = MaterialShapes.Clover4Leaf.toShape(),
                    containerColor = scheme.primaryContainer,
                    contentColor = scheme.onPrimaryContainer,
                )
            },
            GlobeOrbitSpec("affluences_books", latitudeDeg = -44f, startLongitudeDeg = 228f, ringTiltDeg = -8f, direction = 1f, orderIndex = 3) {
                OrbitDrawableIcon(R.drawable.library_art_book_stack, 44.dp)
            },
            GlobeOrbitSpec("coffeecapp_fob", latitudeDeg = 6f, startLongitudeDeg = 300f, ringTiltDeg = 12f, direction = 1f, orderIndex = 4) {
                CoffeecAppFobArt(modifier = Modifier.height(48.dp))
            },
            GlobeOrbitSpec("notifications_bell", latitudeDeg = 34f, startLongitudeDeg = 36f, ringTiltDeg = -7f, direction = 1f, orderIndex = 5) {
                OrbitShapeBadge(
                    icon = Icons.Rounded.Notifications,
                    shape = MaterialShapes.SoftBurst.toShape(),
                    containerColor = scheme.primaryContainer,
                    contentColor = scheme.onPrimaryContainer,
                )
            },
            GlobeOrbitSpec("mensa_bag", latitudeDeg = -52f, startLongitudeDeg = 108f, ringTiltDeg = -6f, direction = 1f, orderIndex = 6) {
                OrbitDrawableIcon(R.drawable.mensa_art_takeaway_bag, 44.dp)
            },
            GlobeOrbitSpec("esse3_30", latitudeDeg = 54f, startLongitudeDeg = 180f, ringTiltDeg = 6f, direction = 1f, orderIndex = 7) {
                ExamGradeBadge(
                    grade = ExamGrade.Numeric(30),
                    size = 40.dp,
                    style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold),
                )
            },
            GlobeOrbitSpec("mensa_pizza", latitudeDeg = -28f, startLongitudeDeg = 252f, ringTiltDeg = 9f, direction = 1f, orderIndex = 8) {
                OrbitDrawableIcon(R.drawable.mensa_art_pizza, 44.dp)
            },
            GlobeOrbitSpec("calendar_event", latitudeDeg = 14f, startLongitudeDeg = 324f, ringTiltDeg = -9f, direction = 1f, orderIndex = 9) {
                OrbitShapeBadge(
                    icon = Icons.Rounded.CalendarMonth,
                    shape = MaterialShapes.Cookie7Sided.toShape(),
                    containerColor = scheme.secondaryContainer,
                    contentColor = scheme.onSecondaryContainer,
                )
            },
            GlobeOrbitSpec("protection_lock", latitudeDeg = -8f, startLongitudeDeg = 60f, ringTiltDeg = 9f, direction = 1f, orderIndex = 10) {
                OrbitShapeBadge(
                    icon = Icons.Rounded.Lock,
                    shape = MaterialShapes.Sunny.toShape(),
                    containerColor = scheme.tertiaryContainer,
                    contentColor = scheme.onTertiaryContainer,
                )
            },
            GlobeOrbitSpec("affluences_chair", latitudeDeg = -34f, startLongitudeDeg = 132f, ringTiltDeg = -12f, direction = 1f, orderIndex = 11) {
                OrbitDrawableIcon(R.drawable.library_art_zone_chair_blue, 44.dp)
            },
            GlobeOrbitSpec("elearning_book", latitudeDeg = -4f, startLongitudeDeg = 204f, ringTiltDeg = -9f, direction = 1f, orderIndex = 12) {
                OrbitShapeBadge(
                    icon = Icons.AutoMirrored.Outlined.MenuBook,
                    shape = MaterialShapes.Cookie9Sided.toShape(),
                    containerColor = scheme.secondaryContainer,
                    contentColor = scheme.onSecondaryContainer,
                )
            },
            GlobeOrbitSpec("affluences_desk", latitudeDeg = 40f, startLongitudeDeg = 276f, ringTiltDeg = 7f, direction = 1f, orderIndex = 13) {
                OrbitDrawableIcon(R.drawable.library_art_desk, 44.dp)
            },
            GlobeOrbitSpec("coffeecapp_nfc", latitudeDeg = -48f, startLongitudeDeg = 348f, ringTiltDeg = 8f, direction = 1f, orderIndex = 14) {
                OrbitShapeBadge(
                    icon = Icons.Rounded.Nfc,
                    shape = MaterialShapes.Cookie12Sided.toShape(),
                    containerColor = scheme.tertiaryContainer,
                    contentColor = scheme.onTertiaryContainer,
                )
            },
        )
    }

    // In Complete mode, fade the whole hero (3D phone + orbiting items) in together once Filament
    // has actually presented its first frames. Keep a tiny non-zero alpha floor (0.001f) while
    // warming so HWUI still runs TextureView.updateTexImage() and fires onSurfaceTextureUpdated.
    val completeReadyAlpha by animateFloatAsState(
        targetValue = if (phoneReady) 1f else 0.001f,
        animationSpec = tween(
            durationMillis = if (fadeInOnReady) 240 else 1,
            easing = FastOutSlowInEasing,
        ),
        label = "complete_phone_ready_alpha",
    )

    val showOrbitingItems by remember(reverseForComplete) {
        derivedStateOf { !reverseForComplete || completeGatherProgressProvider() < 0.999f }
    }

    val density = LocalDensity.current
    // From the hero's middle to the bottom of the screen.
    var centreToBottomPx by remember { mutableFloatStateOf(0f) }

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .onGloballyPositioned {
                centreToBottomPx = it.findRootCoordinates().size.height - it.positionInRoot().y - it.size.height / 2f
            }
            .alpha(completeReadyAlpha),
        contentAlignment = Alignment.Center,
    ) {
        val stageWidthDp = idleStage?.let { with(density) { it.width.toDp().value } } ?: maxWidth.value
        val stageHeightDp = idleStage?.let { with(density) { it.height.toDp().value } } ?: maxHeight.value
        val viewSize = Size(constraints.maxWidth.toFloat(), constraints.maxHeight.toFloat())
        // From the view's middle to where the model is right now.
        val restShift: () -> Offset = {
            if (idleStage == null) {
                Offset.Zero
            } else {
                (idleStage.center - viewSize.center) * (1f - completeZoomProgressProvider().coerceIn(0f, 1f))
            }
        }
        val heroShortDp = minOf(stageWidthDp, stageHeightDp)
        var radiusXDp = (heroShortDp * 0.44f).coerceIn(124f, if (heroShortDp >= 560f) 340f else 168f)
        var radiusYDp = radiusXDp
        var modelScale = idleScaleFactor
        // Half the settled model's height.
        var halfModelDp = stageHeightDp * 0.3f
        drawnRig?.let { rig ->
            val (across, up) = rig.heroFootprint(landscape, stageWidthDp / stageHeightDp, drawnFold)
            val halfWidthDp = across * stageHeightDp * idleScaleFactor / 2f
            val halfHeightDp = up * stageHeightDp * idleScaleFactor / 2f
            // The orbit follows the model's size, so a small device gets a small one.
            val reach = maxOf(halfWidthDp, halfHeightDp) * ORBIT_REACH
            radiusXDp = maxOf(reach, halfWidthDp * ORBIT_SIDE)
                .coerceIn(ORBIT_MIN_DP, maxOf(ORBIT_MIN_DP, stageWidthDp / 2f - 24f))
            // A broad model also needs room above and below, or the items never clear it.
            radiusYDp = maxOf(reach, minOf(halfWidthDp * 2.1f, halfHeightDp * ORBIT_SIDE))
                .coerceIn(ORBIT_MIN_DP, maxOf(ORBIT_MIN_DP, stageHeightDp / 2f - 24f))
            // A model too big for the room its orbit has is drawn smaller.
            val fit = minOf(1f, radiusXDp / (halfWidthDp * ORBIT_SIDE), radiusYDp / (halfHeightDp * ORBIT_REACH))
            modelScale *= fit
            halfModelDp = halfHeightDp * fit
        }

        // The renderer fits the model to its whole view, which has to be undone for a smaller stage.
        val viewToStage = if (idleStage == null) {
            1f
        } else {
            val viewFit = drawnRig?.fitScale(landscape, maxWidth / maxHeight, drawnFold) ?: 1f
            val stageFit = drawnRig?.fitScale(landscape, stageWidthDp / stageHeightDp, drawnFold) ?: 1f
            stageHeightDp / maxHeight.value * stageFit / viewFit
        }

        val entranceX = if (riseFromBottomEdge) 0.1f else 0.44f
        val entranceY = if (riseFromBottomEdge) 0f else -0.46f
        // How far down the view starts. Part of it stays on screen, or it would never draw its first frame.
        val risePx = with(density) {
            val viewHalfPx = stageHeightDp.dp.toPx() / 2f
            (centreToBottomPx + (halfModelDp + 16f).dp.toPx()).coerceAtMost(centreToBottomPx + viewHalfPx - 1f)
        }
        val slidePx = if (landscape) risePx * ENTRANCE_SLANT else 0f

        val (backItems, frontItems, levelCompensationDeg) = if (showOrbitingItems) {
            val gather = completeGatherProgressProvider().coerceIn(0f, 1f)
            val burst = if (reverseForComplete) (1f - gather) else burstAnim.value

            // Project all 15 orbiting items onto a true 3D sphere of steady radius, gently influenced by gyro tilt.
            val tiltYawRad = motion.tiltX * 0.26f
            val tiltPitchRad = motion.tiltY * 0.22f
            val cosTy = cos(tiltYawRad)
            val sinTy = sin(tiltYawRad)
            val cosTp = cos(tiltPitchRad)
            val sinTp = sin(tiltPitchRad)

            val itemCount = orbitItems.size
            val windowWidth = 0.24f
            val windowStride = (1f - windowWidth) / (itemCount - 1).coerceAtLeast(1)

            val projected = orbitItems.map { spec ->
                val startT = spec.orderIndex * windowStride
                val rawLocal = ((burst - startT) / windowWidth).coerceIn(0f, 1f)
                val easedBurst = 1f - (1f - rawLocal) * (1f - rawLocal) * (1f - rawLocal)

                val lon = Math.toRadians(spec.startLongitudeDeg.toDouble()).toFloat() + orbitAngleRad * spec.direction
                val lat = Math.toRadians(spec.latitudeDeg.toDouble()).toFloat()
                val tilt = Math.toRadians(spec.ringTiltDeg.toDouble()).toFloat()

                // True spherical coordinates: higher |lat| pulls closer to the vertical axis via cos(lat).
                val horizR = cos(lat)
                val x0 = horizR * cos(lon)
                val z0 = horizR * sin(lon)
                val y0 = -sin(lat)

                // Apply slight per-ring tilt around the X axis.
                val y1 = y0 * cos(tilt) - z0 * sin(tilt)
                val z1 = y0 * sin(tilt) + z0 * cos(tilt)

                // Apply gentle gyroscope influence to the whole orbital globe.
                val gx = x0 * cosTy + z1 * sinTy
                val gz1 = -x0 * sinTy + z1 * cosTy
                val gy = y1 * cosTp - gz1 * sinTp
                val gz = y1 * sinTp + gz1 * cosTp

                ProjectedOrbitItem(
                    spec = spec,
                    xDp = gx * radiusXDp * easedBurst,
                    yDp = gy * radiusYDp * easedBurst,
                    zNorm = gz,
                    localBurst = easedBurst,
                )
            }

            Triple(
                projected.filter { it.zNorm < 0f }.sortedBy { it.zNorm },
                projected.filter { it.zNorm >= 0f }.sortedBy { it.zNorm },
                -motion.tiltX * 22f,
            )
        } else {
            Triple(emptyList(), emptyList(), 0f)
        }

        // Back hemisphere of orbiting items (behind the 3D phone).
        // Keyed by item ID so crossing zNorm = 0 never swaps Compose RenderNode slots.
        backItems.forEach { item ->
            key(item.spec.id) {
                OrbitingGlobeItem(
                    item = item,
                    levelCompensationDeg = levelCompensationDeg,
                    zOrder = 1f + (item.zNorm + 1f) * 0.5f,
                    shift = restShift,
                )
            }
        }

        // Middle layer: transparent Filament 3D phone.
        //    Read gather/zoom/lift/turn inside poseProvider (Choreographer thread) so Phase 2 zoom
        //    never triggers Compose recompositions on the main thread.
        FilamentPhone3DView(
            screenMode = Phone3DScreenMode.HomeWithShapes,
            onFirstFrameRendered = { phoneReady = true },
            unfoldAfterFirstFrame = !reverseForComplete,
            poseProvider = {
                val swayYaw = sin(motion.phaseRad) * 6.5f
                val tiltYaw = motion.tiltX * 16f
                val tiltRoll = motion.tiltX * 6f
                val swayPitch = cos(motion.phaseRad) * 2.2f
                if (reverseForComplete) {
                    val gather = completeGatherProgressProvider().coerceIn(0f, 1f)
                    val zoom = completeZoomProgressProvider().coerceIn(0f, 1f)
                    val settleScale = 0.85f + 0.15f * gather
                    val invZ = 1f - zoom
                    val baseScale = 1.06f * settleScale * modelScale * viewToStage
                    Phone3DPose(
                        pitchDeg = (-20f + swayPitch + motion.tiltY * 12f) * invZ,
                        yawDeg = (-12f + (swayYaw + tiltYaw) * sway) * invZ,
                        rollDeg = tiltRoll * sway * invZ,
                        scale = baseScale,
                        offsetX = 0f,
                        offsetY = idleOffsetY * invZ,
                        fullScreenZoomFraction = zoom,
                        screenTransitionProgress = zoom,
                        shiftX = restShift().x / viewSize.width,
                        shiftY = restShift().y / viewSize.height,
                    )
                } else {
                    val lift = liftAnim.value
                    val turn = turnAnim.value
                    val settleScale = settleScaleAnim.value
                    val idle = turn * swayInAnim.value
                    val pitch = 76f * (1f - lift) - 20f * turn + (swayPitch + motion.tiltY * 12f) * idle
                    val yaw = 168f - 180f * turn + (swayYaw + tiltYaw) * sway * idle
                    val roll = -14f * (1f - lift) + tiltRoll * sway * idle
                    Phone3DPose(
                        pitchDeg = pitch,
                        yawDeg = yaw,
                        rollDeg = roll,
                        scale = (0.78f + 0.28f * lift) * settleScale * modelScale,
                        offsetX = entranceX * (1f - lift),
                        offsetY = entranceY * (1f - lift),
                    )
                }
            },
            modifier = Modifier
                .fillMaxSize()
                .zIndex(5f)
                .offset {
                    val away = if (riseFromBottomEdge) 1f - liftAnim.value else 0f
                    IntOffset((away * slidePx).roundToInt(), (away * risePx).roundToInt())
                },
        )

        // Front hemisphere of orbiting items (in front of the 3D phone).
        frontItems.forEach { item ->
            key(item.spec.id) {
                OrbitingGlobeItem(
                    item = item,
                    levelCompensationDeg = levelCompensationDeg,
                    zOrder = 10f + item.zNorm,
                    shift = restShift,
                )
            }
        }
    }
}

@Composable
private fun OrbitingGlobeItem(
    item: ProjectedOrbitItem,
    levelCompensationDeg: Float,
    zOrder: Float,
    shift: () -> Offset,
) {
    if (item.localBurst <= 0.01f) return
    val depthFactor = ((item.zNorm + 1f) * 0.5f).coerceIn(0f, 1f) // 0 = far back, 1 = close front
    val perspectiveScale = (0.74f + 0.36f * depthFactor) * item.localBurst
    // Keep front-hemisphere items 100% opaque so they never look semi-transparent over the phone;
    // gently dim only while passing behind the phone (zNorm < 0).
    val depthAlpha = if (item.zNorm >= 0f) {
        item.localBurst
    } else {
        (0.76f + 0.24f * (item.zNorm + 1f).coerceIn(0f, 1f)) * item.localBurst
    }

    Box(
        modifier = Modifier
            .offset(x = item.xDp.dp, y = item.yDp.dp)
            .zIndex(zOrder)
            .graphicsLayer {
                scaleX = perspectiveScale
                scaleY = perspectiveScale
                alpha = depthAlpha
                rotationZ = levelCompensationDeg
                translationX = shift().x
                translationY = shift().y
            },
        contentAlignment = Alignment.Center,
    ) {
        item.spec.content()
    }
}

@Composable
private fun OrbitDrawableIcon(
    @DrawableRes drawableRes: Int,
    size: Dp,
) {
    Image(
        painter = painterResource(drawableRes),
        contentDescription = null,
        contentScale = ContentScale.Fit,
        modifier = Modifier.size(size),
    )
}

@Composable
private fun OrbitShapeBadge(
    icon: ImageVector,
    shape: Shape,
    containerColor: Color,
    contentColor: Color,
) {
    // No hardware elevation shadow on non-convex MaterialShapes (HWUI falls back to a square shadow box).
    Box(
        modifier = Modifier
            .size(44.dp)
            .clip(shape)
            .background(containerColor),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = contentColor,
            modifier = Modifier.size(22.dp),
        )
    }
}

@Preview(name = "WelcomePhone3DHero · Light", showBackground = true, widthDp = 390, heightDp = 640)
@Composable
private fun WelcomePhone3DHeroLightPreview() {
    BicoccaTheme(dark = false) {
        CompositionLocalProvider(LocalDeviceType provides DeviceType.Phone) {
            ProvideHapticManager(enabled = false) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(MaterialTheme.colorScheme.surface),
                    contentAlignment = Alignment.Center,
                ) {
                    WelcomePhone3DHero(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(520.dp),
                    )
                }
            }
        }
    }
}

@Preview(name = "WelcomePhone3DHero · Dark", showBackground = true, widthDp = 390, heightDp = 640, uiMode = Configuration.UI_MODE_NIGHT_YES, backgroundColor = PreviewBgDark)
@Composable
private fun WelcomePhone3DHeroDarkPreview() {
    BicoccaTheme(dark = true) {
        CompositionLocalProvider(LocalDeviceType provides DeviceType.Phone) {
            ProvideHapticManager(enabled = false) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(MaterialTheme.colorScheme.surface),
                    contentAlignment = Alignment.Center,
                ) {
                    WelcomePhone3DHero(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(520.dp),
                    )
                }
            }
        }
    }
}
