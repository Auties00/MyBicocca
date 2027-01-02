package it.attendance100.mybicocca.ui.screen.onboarding.component

import android.graphics.Matrix
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.ImageShader
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.imageResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.ui.screen.calendar.component.CalendarSegmentedControl
import it.attendance100.mybicocca.ui.screen.calendar.component.DayEventsLayer
import it.attendance100.mybicocca.ui.screen.calendar.component.DayStrip
import it.attendance100.mybicocca.ui.screen.calendar.component.HourGutterColumn
import it.attendance100.mybicocca.ui.screen.calendar.component.TimelineGutterWidth
import it.attendance100.mybicocca.ui.screen.calendar.component.WeekEventsLayer
import it.attendance100.mybicocca.ui.screen.calendar.component.timelineHeightFor
import it.attendance100.mybicocca.ui.screen.calendar.state.CalendarViewMode
import it.attendance100.mybicocca.ui.screen.calendar.theme.ProvideEventPalette
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.toShape
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import it.attendance100.mybicocca.ui.screen.onboarding.component.phone3d.WelcomePhone3DHero
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.domain.model.elearning.course.CourseFilter
import it.attendance100.mybicocca.ui.navigation.route.ShellTab
import kotlinx.coroutines.delay

/**
 * The first screen: what MyBicocca is, over a live 3D phone and orbiting badges ([use3D], the first launch) or
 * a live mockup of the calendar; adding an account asks for another account instead ([addingAccount]). The
 * mockup's device frame is where the app shrinks to and grows from when an account is added, so
 * [onPhonePositioned] reports it and [hidePhone] hides it while the zoom draws it on top; its slides wait for
 * the zoom to end.
 */
@Composable
internal fun WelcomeStepPage(
    applySystemBarPadding: Boolean,
    onStart: () -> Unit,
    modifier: Modifier = Modifier,
    addingAccount: Boolean = false,
    use3D: Boolean = false,
    external3DHero: Boolean = false,
    chromeAlphaProvider: () -> Float = { 1f },
    hidePhone: Boolean = false,
    onPhonePositioned: (LayoutCoordinates) -> Unit = {},
    onSlideChanged: (Int) -> Unit = {},
) {
    if (use3D) {
        // The same width at which the step layout splits into two columns.
        BoxWithConstraints(modifier = modifier.fillMaxSize()) {
            WelcomeStepBody(
                wide = maxWidth >= 600.dp,
                applySystemBarPadding = applySystemBarPadding,
                addingAccount = addingAccount,
                external3DHero = external3DHero,
                chromeAlphaProvider = chromeAlphaProvider,
                onStart = onStart,
            )
        }
        return
    }
    val deviceType = LocalDeviceType.current
    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        wideCopyAlignment = Alignment.Start,
        modifier = modifier,
        hero = {
            WelcomePreviewScene(
                deviceType = deviceType,
                cycling = !hidePhone,
                onSlideChanged = onSlideChanged,
                frameModifier = Modifier
                    .onGloballyPositioned(onPhonePositioned)
                    .alpha(if (hidePhone) 0f else 1f),
            )
        },
        copy = { WelcomeStepCopy(centered = deviceType == DeviceType.Phone, addingAccount = addingAccount) },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_welcome_cta),
                primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                primaryTestTag = OnboardingTestTags.WELCOME_START,
                onPrimaryClick = onStart,
            )
        },
    )
}

@Composable
private fun WelcomeStepBody(
    wide: Boolean,
    applySystemBarPadding: Boolean,
    addingAccount: Boolean,
    external3DHero: Boolean,
    chromeAlphaProvider: () -> Float,
    onStart: () -> Unit,
) {
    if (external3DHero) {
        // The 3D hero lives in OnboardingContent's full-screen root Box (matching Complete3DStepPage)
        // so the reverse intro zoom and cancel zoom span edge-to-edge unclipped.
        OnboardingUnifiedStepLayout(
            applySystemBarPadding = applySystemBarPadding,
            wideCopyAlignment = Alignment.Start,
            wideHeroWidthFraction = WIDE_3D_HERO_WIDTH_FRACTION,
            hero = { Spacer(Modifier.fillMaxSize()) },
            copy = {
                WelcomeStepCopy(
                    centered = !wide,
                    addingAccount = addingAccount,
                    modifier = Modifier.graphicsLayer { alpha = chromeAlphaProvider() },
                )
            },
            bottomActions = {
                Box(modifier = Modifier.graphicsLayer { alpha = chromeAlphaProvider() }) {
                    OnboardingSegmentedActionRow(
                        primaryText = stringResource(R.string.onboarding_welcome_cta),
                        primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                        primaryTestTag = OnboardingTestTags.WELCOME_START,
                        onPrimaryClick = onStart,
                    )
                }
            },
        )
        return
    }
    if (!wide) {
        // Render the 3D phone edge-to-edge behind the step layout so the entering phone and
        // orbiting items are never clipped by the hero slot's horizontal or bottom bounds.
        Box(modifier = Modifier.fillMaxSize()) {
            WelcomePhone3DHero(
                idleScaleFactor = 0.54f,
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer { translationY = (-76).dp.toPx() },
            )
            OnboardingUnifiedStepLayout(
                applySystemBarPadding = applySystemBarPadding,
                wideCopyAlignment = Alignment.Start,
                hero = { Spacer(Modifier.fillMaxSize()) },
                copy = { WelcomeStepCopy(centered = true, addingAccount = addingAccount) },
                bottomActions = {
                    OnboardingSegmentedActionRow(
                        primaryText = stringResource(R.string.onboarding_welcome_cta),
                        primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                        primaryTestTag = OnboardingTestTags.WELCOME_START,
                        onPrimaryClick = onStart,
                    )
                },
            )
        }
        return
    }
    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        wideCopyAlignment = Alignment.Start,
        wideHeroWidthFraction = WIDE_3D_HERO_WIDTH_FRACTION,
        hero = { WelcomePhone3DHero(idleScaleFactor = 1.05f, riseFromBottomEdge = true) },
        copy = { WelcomeStepCopy(centered = false, addingAccount = addingAccount) },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_welcome_cta),
                primaryLeadingIcon = Icons.AutoMirrored.Rounded.ArrowForward,
                primaryTestTag = OnboardingTestTags.WELCOME_START,
                onPrimaryClick = onStart,
            )
        },
    )
}

/** On-screen size of one doodles tile before the backdrop's tilt and zoom, on every screen density. */
private val DoodlesTileSize = 180.dp

/**
 * Low-saturation tiled Bicocca doodles pattern behind all onboarding screens, fading softly into
 * the surface at the bottom so the headline and primary CTA remain crisp and uncluttered.
 *
 * Glides subtly horizontally as [stepIndex] changes, giving the impression of a distant backdrop
 * behind the foreground onboarding pages.
 */
@Composable
internal fun OnboardingDoodlesBackdrop(
    modifier: Modifier = Modifier,
    stepIndex: Int = 0,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val tile = ImageBitmap.imageResource(R.drawable.onboarding_doodles_tile)
    val motion = rememberOnboardingFloatMotion()

    val animatedStep by animateFloatAsState(
        targetValue = stepIndex.toFloat(),
        animationSpec = tween(durationMillis = 380, easing = FastOutSlowInEasing),
        label = "doodles_backdrop_parallax",
    )

    // Clean app surface with higher-contrast, moderately tinted doodles so the pattern reads
    // clearly without oversaturating the background.
    val patternTint = remember(scheme.onSurface, scheme.primary, dark) {
        lerp(scheme.onSurface, scheme.primary, if (dark) 0.65f else 0.750f)
            .copy(alpha = if (dark) 0.35f else 0.25f)
    }
    // The tile is a nodpi bitmap, so it is scaled to a fixed dp size: at its raw pixel size it
    // would look several times larger on a low-density screen than on a sharp one.
    val tilePx = with(LocalDensity.current) { DoodlesTileSize.toPx() }
    val tileBrush = remember(tile, tilePx) {
        val scale = tilePx / tile.width.coerceAtLeast(1)
        ShaderBrush(
            ImageShader(tile, TileMode.Repeated, TileMode.Repeated).apply {
                setLocalMatrix(Matrix().apply { setScale(scale, scale) })
            },
        )
    }

    Box(
        modifier = modifier
            .background(scheme.surface)
            .clipToBounds(),
    ) {
        // 2.5D angled wall receding toward the top-left (matching the 3D phone's resting tilt),
        // with subtle inverse sensor tilt/parallax so the distant backdrop moves cohesively with the phone.
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .graphicsLayer {
                    rotationX = 22f - motion.tiltY * 2.7f
                    rotationY = -16f - motion.tiltX * 3.3f
                    translationX = -motion.tiltX * 5.5.dp.toPx()
                    translationY = -motion.tiltY * 4.dp.toPx()
                    scaleX = 1.72f
                    scaleY = 1.72f
                    cameraDistance = 10f * density
                },
        ) {
            val tileWidth = tilePx.coerceAtLeast(1f)
            // Small parallax stride (~64dp per step) gliding along the angled wall.
            val rawOffsetX = -animatedStep * 64.dp.toPx()
            val wrappedOffsetX = ((rawOffsetX % tileWidth) + tileWidth) % tileWidth - tileWidth

            // Drawn well past the layer, whose tilt would otherwise uncover a corner of a wide screen.
            withTransform({ translate(left = wrappedOffsetX) }) {
                drawRect(
                    brush = tileBrush,
                    topLeft = Offset(-size.width, -size.height),
                    size = Size(width = size.width * 3f, height = size.height * 3f),
                    colorFilter = ColorFilter.tint(patternTint),
                )
            }
        }
        // Flat surface fade so copy + CTA at the bottom stay clean and uncluttered.
        Canvas(modifier = Modifier.fillMaxSize()) {
            drawRect(
                brush = Brush.verticalGradient(
                    colorStops = arrayOf(
                        0.0f to scheme.surface.copy(alpha = 0.22f),
                        0.55f to scheme.surface.copy(alpha = 0.0f),
                        0.78f to scheme.surface.copy(alpha = 0.72f),
                        1.0f to scheme.surface,
                    ),
                ),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun WelcomeStepCopy(
    centered: Boolean,
    modifier: Modifier = Modifier,
    addingAccount: Boolean = false,
) {
    val scheme = MaterialTheme.colorScheme
    val align = if (centered) Alignment.CenterHorizontally else Alignment.Start
    val textAlign = if (centered) TextAlign.Center else TextAlign.Start

    Column(
        modifier = modifier.fillMaxWidth(),
        horizontalAlignment = align,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(
            text = stringResource(if (addingAccount) R.string.onboarding_add_welcome_headline else R.string.onboarding_welcome_headline),
            style = MaterialTheme.typography.headlineMediumEmphasized,
            fontWeight = FontWeight.Bold,
            color = scheme.onSurface,
            textAlign = textAlign,
        )
        Text(
            text = stringResource(if (addingAccount) R.string.onboarding_add_welcome_body else R.string.onboarding_welcome_body),
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
            textAlign = textAlign,
        )
    }
}

@Composable
internal fun WelcomePreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
    cycling: Boolean = true,
    onSlideChanged: (Int) -> Unit = {},
    frameModifier: Modifier = Modifier,
) {
    var slideIndex by remember { mutableIntStateOf(0) }

    LaunchedEffect(cycling) {
        while (cycling) {
            delay(2600L)
            slideIndex = (slideIndex + 1) % 3
            onSlideChanged(slideIndex)
        }
    }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier, frameModifier = frameModifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewAppShell(
                deviceType = deviceType,
                selectedTab = welcomeTabOf(slideIndex),
            ) {
                AnimatedContent(
                    targetState = slideIndex,
                    transitionSpec = {
                        (slideInHorizontally(tween(420, easing = FastOutSlowInEasing)) { it / 4 } +
                            fadeIn(tween(340))) togetherWith
                            (slideOutHorizontally(tween(360, easing = FastOutSlowInEasing)) { -it / 4 } +
                                fadeOut(tween(260)))
                    },
                    label = "welcome_real_app_tour",
                    modifier = Modifier.fillMaxSize(),
                ) { slide ->
                    WelcomeTourSlide(slide)
                }
            }
        }
    }
}

/** One slide of the Welcome mockup, still, as the zoom between it and the app draws it. */
@Composable
internal fun WelcomeTourScreen(slide: Int, deviceType: DeviceType = LocalDeviceType.current) {
    VirtualDeviceViewport(deviceType = deviceType) {
        PreviewAppShell(deviceType = deviceType, selectedTab = welcomeTabOf(slide)) {
            WelcomeTourSlide(slide)
        }
    }
}

private fun welcomeTabOf(slide: Int) = if (slide == 2) ShellTab.Elearning else ShellTab.Calendar

@Composable
private fun WelcomeTourSlide(slide: Int) {
    when (slide) {
        0 -> RealCalendarPreviewContent(
            viewMode = CalendarViewMode.DAY,
            modifier = Modifier.fillMaxSize(),
        )

        1 -> RealCalendarPreviewContent(
            viewMode = CalendarViewMode.WEEK,
            modifier = Modifier.fillMaxSize(),
        )

        else -> RealElearningPreviewContent(
            selectedFilter = CourseFilter.All,
            autoScroll = false,
            modifier = Modifier.fillMaxSize(),
        )
    }
}

@Composable
internal fun RealCalendarPreviewContent(
    viewMode: CalendarViewMode,
    modifier: Modifier = Modifier,
) {
    val dark = LocalDarkTheme.current
    val scheme = MaterialTheme.colorScheme
    val highlightColor = if (dark) scheme.primaryContainer else scheme.primary
    val minuteHeight = 0.88.dp
    val timelineHeight = timelineHeightFor(minuteHeight, OnboardingDemoFixtures.timelineWindow)

    ProvideEventPalette(dark = dark) {
        Column(modifier = modifier.fillMaxSize()) {
            Spacer(Modifier.height(14.dp))
            CalendarSegmentedControl(
                viewMode = viewMode,
                selectedDay = OnboardingDemoFixtures.today,
                weekStart = OnboardingDemoFixtures.weekStart,
                selectedMonth = OnboardingDemoFixtures.selectedMonth,
                onSelect = {},
            )
            Spacer(Modifier.height(14.dp))

            Box(modifier = Modifier.fillMaxWidth()) {
                if (viewMode == CalendarViewMode.DAY) {
                    // Selected-day highlight pill behind Thursday (index 3) matching DayView.
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp),
                        horizontalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Spacer(Modifier.width(TimelineGutterWidth))
                        repeat(7) { idx ->
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .height(50.dp)
                                    .then(
                                        if (idx == 3) {
                                            Modifier
                                                .clip(CircleShape)
                                                .background(highlightColor)
                                        } else {
                                            Modifier
                                        },
                                    ),
                            )
                        }
                    }
                }
                DayStrip(
                    weekStart = OnboardingDemoFixtures.weekStart,
                    contentPadding = PaddingValues(horizontal = 14.dp),
                    leadingSpacerWidth = TimelineGutterWidth,
                    highlightOf = { day ->
                        if (viewMode == CalendarViewMode.DAY && day == OnboardingDemoFixtures.today) 1f else 0f
                    },
                )
            }

            Spacer(Modifier.height(10.dp))

            Row(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .clipToBounds()
                    .padding(horizontal = 14.dp),
            ) {
                HourGutterColumn(
                    minuteHeight = minuteHeight,
                    window = OnboardingDemoFixtures.timelineWindow,
                    modifier = Modifier.height(timelineHeight),
                )
                if (viewMode == CalendarViewMode.DAY) {
                    DayEventsLayer(
                        selectedDay = OnboardingDemoFixtures.today,
                        events = OnboardingDemoFixtures.eventsByDay[OnboardingDemoFixtures.today].orEmpty(),
                        onEventClick = {},
                        minuteHeight = minuteHeight,
                        window = OnboardingDemoFixtures.timelineWindow,
                        modifier = Modifier
                            .weight(1f)
                            .height(timelineHeight),
                    )
                } else {
                    WeekEventsLayer(
                        weekStart = OnboardingDemoFixtures.weekStart,
                        eventsByDay = OnboardingDemoFixtures.eventsByDay,
                        onEventClick = {},
                        minuteHeight = minuteHeight,
                        window = OnboardingDemoFixtures.timelineWindow,
                        modifier = Modifier
                            .weight(1f)
                            .height(timelineHeight),
                    )
                }
            }
        }
    }
}

@OnboardingScreenPreviews
@Composable
private fun WelcomeStepPagePreview() {
    OnboardingPreviewTheme {
        WelcomeStepPage(applySystemBarPadding = false, onStart = {})
    }
}

@OnboardingScreenPreviews
@Composable
private fun AddAccountWelcomeStepPagePreview() {
    OnboardingPreviewTheme {
        WelcomeStepPage(applySystemBarPadding = false, onStart = {}, addingAccount = true, use3D = true)
    }
}
