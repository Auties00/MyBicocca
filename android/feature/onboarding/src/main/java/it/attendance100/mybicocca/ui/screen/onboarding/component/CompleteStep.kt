package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Login
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp as lerpColor
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.lerp as lerpDp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.ui.component.brand.MyBicoccaWordmark
import it.attendance100.mybicocca.ui.navigation.route.ShellTab
import it.attendance100.mybicocca.ui.screen.calendar.theme.DarkEventPalette
import it.attendance100.mybicocca.ui.screen.calendar.theme.EventColorVariant
import it.attendance100.mybicocca.ui.screen.calendar.theme.EventPalette
import it.attendance100.mybicocca.ui.screen.calendar.theme.LightEventPalette
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import java.time.DayOfWeek
import java.time.format.TextStyle
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val HourRowHeight = 58.dp
private val TimelineTopInset = 8.dp
private val HourGutterWidth = 38.dp
private const val TimelineFirstHour = 8
private const val TimelineLastHour = 18
private const val TodayNowIndicatorOffsetHours = 2.85f

private data class PreviewScheduleEvent(
    val startOffsetHours: Float,
    val durationHours: Float,
    val titleFraction: Float,
    val locationFraction: Float,
    val swatch: (EventPalette) -> EventColorVariant,
)

private val PreviewDaySchedules: List<List<PreviewScheduleEvent>> = listOf(
    listOf(
        PreviewScheduleEvent(
            startOffsetHours = 0.65f,
            durationHours = 1.85f,
            titleFraction = 0.64f,
            locationFraction = 0.36f,
            swatch = { it.inProgress },
        ),
        PreviewScheduleEvent(
            startOffsetHours = 3.25f,
            durationHours = 1.9f,
            titleFraction = 0.74f,
            locationFraction = 0.44f,
            swatch = { it.variants[7] },
        ),
        PreviewScheduleEvent(
            startOffsetHours = 5.75f,
            durationHours = 2.0f,
            titleFraction = 0.58f,
            locationFraction = 0.34f,
            swatch = { it.appointment },
        ),
    ),
    listOf(
        PreviewScheduleEvent(
            startOffsetHours = 1.0f,
            durationHours = 2.0f,
            titleFraction = 0.70f,
            locationFraction = 0.40f,
            swatch = { it.variants[5] },
        ),
        PreviewScheduleEvent(
            startOffsetHours = 3.55f,
            durationHours = 1.75f,
            titleFraction = 0.54f,
            locationFraction = 0.32f,
            swatch = { it.variants[0] },
        ),
        PreviewScheduleEvent(
            startOffsetHours = 5.85f,
            durationHours = 2.0f,
            titleFraction = 0.76f,
            locationFraction = 0.42f,
            swatch = { it.variants[10] },
        ),
    ),
)

/**
 * The last screen, whose "Entra" zooms into the app; [addingAccount] words it for an added account. The first
 * launch ([use3D]) shows the 3D phone, drawn behind the step by the screen, and adding an account the flat mockup
 * its zoom grows from.
 */
@Composable
internal fun CompleteStepPage(
    applySystemBarPadding: Boolean,
    onEnterApp: () -> Unit,
    modifier: Modifier = Modifier,
    use3D: Boolean = false,
    chromeAlphaProvider: () -> Float = { 1f },
    hideInlinePhone: Boolean = false,
    onPhonePositioned: (LayoutCoordinates) -> Unit = {},
    onPreviewDayChanged: (Int) -> Unit = {},
    addingAccount: Boolean = false,
) {
    if (use3D) {
        Complete3DStepPage(applySystemBarPadding, onEnterApp, modifier, chromeAlphaProvider, addingAccount)
    } else {
        FlatCompleteStepPage(applySystemBarPadding, hideInlinePhone, onPhonePositioned, onPreviewDayChanged, onEnterApp, modifier, addingAccount)
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun Complete3DStepPage(
    applySystemBarPadding: Boolean,
    onEnterApp: () -> Unit,
    modifier: Modifier = Modifier,
    chromeAlphaProvider: () -> Float = { 1f },
    addingAccount: Boolean = false,
) {
    val scheme = MaterialTheme.colorScheme

    // The 3D hero lives in OnboardingContent's full-screen root Box, so the zoom is never clipped by the page; this
    // page only keeps its place. The copy sits as on the Welcome step.
    BoxWithConstraints(modifier = modifier.fillMaxSize()) {
        val wide = maxWidth >= 600.dp
        val align = if (wide) Alignment.Start else Alignment.CenterHorizontally
        val textAlign = if (wide) TextAlign.Start else TextAlign.Center
        OnboardingUnifiedStepLayout(
            applySystemBarPadding = applySystemBarPadding,
            wideCopyAlignment = Alignment.Start,
            wideHeroWidthFraction = WIDE_3D_HERO_WIDTH_FRACTION,
            hero = { Spacer(Modifier.fillMaxSize()) },
            copy = {
                Column(
                    horizontalAlignment = align,
                    modifier = Modifier.graphicsLayer { alpha = chromeAlphaProvider() },
                ) {
                    Text(
                        text = stringResource(if (addingAccount) R.string.onboarding_add_complete_title else R.string.onboarding_complete_title),
                        style = MaterialTheme.typography.headlineSmallEmphasized,
                        fontWeight = FontWeight.Bold,
                        color = scheme.onSurface,
                        textAlign = textAlign,
                    )
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = stringResource(if (addingAccount) R.string.onboarding_add_complete_body else R.string.onboarding_complete_feedback_note),
                        style = MaterialTheme.typography.bodyMedium,
                        color = scheme.onSurfaceVariant,
                        textAlign = textAlign,
                        modifier = Modifier.widthIn(max = 360.dp),
                    )
                }
            },
            bottomActions = {
                Box(modifier = Modifier.graphicsLayer { alpha = chromeAlphaProvider() }) {
                    OnboardingSegmentedActionRow(
                        primaryText = stringResource(R.string.onboarding_complete_cta),
                        primaryLeadingIcon = Icons.AutoMirrored.Rounded.Login,
                        primaryTestTag = OnboardingTestTags.COMPLETE_ENTER,
                        onPrimaryClick = onEnterApp,
                    )
                }
            },
        )
    }
}

/**
 * Full-screen landing overlay that crossfades over the zoomed-in 3D phone screen so the real
 * [MyBicoccaWordmark] (with shared-element handoff) seamlessly flies into the main app bar.
 */
@Composable
internal fun Phone3DWordmarkLandingOverlay(
    zoomProgressProvider: () -> Float,
    modifier: Modifier = Modifier,
) {
    val visible by remember(zoomProgressProvider) {
        androidx.compose.runtime.derivedStateOf { zoomProgressProvider() > 0.905f }
    }
    if (!visible) return

    Box(
        modifier = modifier
            .fillMaxSize()
            .graphicsLayer {
                alpha = ((zoomProgressProvider() - 0.91f) / 0.09f).coerceIn(0f, 1f)
            }
            .background(MaterialTheme.colorScheme.surface),
        contentAlignment = Alignment.Center,
    ) {
        MyBicoccaWordmark(
            fontSize = 34.sp,
            fontWeight = FontWeight.Bold,
            sharedElement = true,
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun FlatCompleteStepPage(
    applySystemBarPadding: Boolean,
    hideInlinePhone: Boolean,
    onPhonePositioned: (LayoutCoordinates) -> Unit,
    onPreviewDayChanged: (Int) -> Unit,
    onEnterApp: () -> Unit,
    modifier: Modifier = Modifier,
    addingAccount: Boolean = false,
) {
    val scheme = MaterialTheme.colorScheme
    val deviceType = LocalDeviceType.current

    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        hero = {
            OnboardingDeviceFrame(
                deviceType = deviceType,
                frameModifier = Modifier
                    .onGloballyPositioned(onPhonePositioned)
                    .alpha(if (hideInlinePhone) 0f else 1f),
            ) {
                CompleteSkeletonHomeScreen(
                    deviceType = deviceType,
                    animateCycle = true,
                    onActiveDayChanged = onPreviewDayChanged,
                )
            }
        },
        copy = {
            Text(
                text = stringResource(if (addingAccount) R.string.onboarding_add_complete_title else R.string.onboarding_complete_title),
                style = MaterialTheme.typography.headlineSmallEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(10.dp))
            Text(
                text = stringResource(if (addingAccount) R.string.onboarding_add_complete_body else R.string.onboarding_complete_feedback_note),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 360.dp),
            )
        },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_complete_cta),
                primaryLeadingIcon = Icons.AutoMirrored.Rounded.Login,
                primaryTestTag = OnboardingTestTags.COMPLETE_ENTER,
                onPrimaryClick = onEnterApp,
            )
        },
        modifier = modifier,
    )
}

/**
 * A device frame growing from [phoneBoundsInRoot] to the whole screen as [zoomProgress] goes from
 * 0 to 1, its [screen] fading out near the end while the wordmark takes over on a plain surface.
 * Played backwards it shrinks the app into the frame. Without bounds, only the wordmark is drawn.
 */
@Composable
internal fun PhoneZoomToAppOverlay(
    phoneBoundsInRoot: Rect?,
    rootSize: IntSize,
    zoomProgress: Float,
    modifier: Modifier = Modifier,
    screen: @Composable () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val density = LocalDensity.current
    val deviceType = LocalDeviceType.current
    val spec = rememberOnboardingDeviceSpec(deviceType)

    val p = zoomProgress.coerceIn(0f, 1f)
    val landingAlpha = ((p - 0.70f) / 0.30f).coerceIn(0f, 1f)
    val hasFrame = phoneBoundsInRoot != null && phoneBoundsInRoot.width > 0f && phoneBoundsInRoot.height > 0f &&
        rootSize.width > 0 && rootSize.height > 0
    if (!hasFrame) {
        Box(
            modifier = modifier.fillMaxSize().background(scheme.surface),
            contentAlignment = Alignment.Center,
        ) {
            MyBicoccaWordmark(fontSize = 34.sp, fontWeight = FontWeight.Bold, sharedElement = true)
        }
        return
    }
    checkNotNull(phoneBoundsInRoot)
    val curLeft = lerp(phoneBoundsInRoot.left, 0f, p)
    val curTop = lerp(phoneBoundsInRoot.top, 0f, p)
    val curWidthDp = with(density) { lerp(phoneBoundsInRoot.width, rootSize.width.toFloat(), p).toDp() }
    val curHeightDp = with(density) { lerp(phoneBoundsInRoot.height, rootSize.height.toFloat(), p).toDp() }

    val outerRadius = lerpDp(spec.outerCornerRadius, 0.dp, p)
    val innerRadius = lerpDp(spec.innerCornerRadius, 0.dp, p)
    val bezelPadding = lerpDp(spec.bezelPadding, 0.dp, p)
    val shadowElevation = lerpDp(14.dp, 0.dp, p)
    val borderAlpha = (1f - p * 1.6f).coerceIn(0f, 1f)

    val contentAlpha = 1f - ((p - 0.62f) / 0.32f).coerceIn(0f, 1f)

    val outerShape = RoundedCornerShape(outerRadius)
    val innerShape = RoundedCornerShape(innerRadius)

    Box(modifier = modifier.fillMaxSize()) {
        Box(
            modifier = Modifier
                .offset { IntOffset(curLeft.roundToInt(), curTop.roundToInt()) }
                .size(curWidthDp, curHeightDp)
                .shadow(
                    elevation = shadowElevation,
                    shape = outerShape,
                    ambientColor = scheme.scrim.copy(alpha = 0.14f),
                    spotColor = scheme.scrim.copy(alpha = 0.18f),
                )
                .clip(outerShape)
                .background(scheme.surfaceContainerHighest)
                .border(1.dp, scheme.outlineVariant.copy(alpha = 0.7f * borderAlpha), outerShape)
                .padding(bezelPadding),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .clip(innerShape)
                    .background(scheme.surface),
            ) {
                Box(modifier = Modifier.fillMaxSize().alpha(contentAlpha)) {
                    screen()
                }
            }
        }

        if (landingAlpha > 0.01f) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .alpha(landingAlpha)
                    .background(scheme.surface),
                contentAlignment = Alignment.Center,
            ) {
                // Flies into the app bar as the app fades in.
                MyBicoccaWordmark(
                    fontSize = 34.sp,
                    fontWeight = FontWeight.Bold,
                    sharedElement = true,
                )
            }
        }
    }
}

/** The Complete mockup, still on [dayIndex], as the zoom into the app draws it. */
@Composable
internal fun CompletePreviewScreen(dayIndex: Int) {
    CompleteSkeletonHomeScreen(deviceType = LocalDeviceType.current, animateCycle = false, fixedDayIndex = dayIndex)
}

@Composable
private fun CompleteSkeletonHomeScreen(
    deviceType: DeviceType,
    animateCycle: Boolean,
    fixedDayIndex: Int = 0,
    onActiveDayChanged: (Int) -> Unit = {},
) {
    val dark = LocalDarkTheme.current
    val palette = if (dark) DarkEventPalette else LightEventPalette
    val wide = deviceType != DeviceType.Phone

    var activeDayIndex by remember(fixedDayIndex, animateCycle) {
        mutableIntStateOf(if (animateCycle) 0 else fixedDayIndex.coerceIn(0, PreviewDaySchedules.lastIndex))
    }
    val highlightDay = remember(fixedDayIndex, animateCycle) {
        Animatable(if (animateCycle) 2f else 2f + fixedDayIndex.coerceIn(0, PreviewDaySchedules.lastIndex))
    }
    val timelineSlide = remember { Animatable(0f) }
    val timelineAlpha = remember { Animatable(1f) }
    val cardHydrates = remember(animateCycle) {
        List(3) { Animatable(if (animateCycle) 0f else 1f) }
    }
    val nowLineProgress = remember(fixedDayIndex, animateCycle) {
        Animatable(if (!animateCycle && fixedDayIndex == 0) 1f else 0f)
    }
    val shimmerSweep = remember { Animatable(-0.5f) }

    LaunchedEffect(animateCycle) {
        if (!animateCycle) return@LaunchedEffect
        var currentDay = 0
        while (true) {
            activeDayIndex = currentDay
            onActiveDayChanged(currentDay)

            shimmerSweep.snapTo(-0.45f)
            shimmerSweep.animateTo(1.45f, tween(durationMillis = 920, easing = LinearEasing))

            coroutineScope {
                cardHydrates.forEachIndexed { index, anim ->
                    launch {
                        delay(index * 125L)
                        anim.animateTo(
                            targetValue = 1f,
                            animationSpec = spring(
                                dampingRatio = 0.78f,
                                stiffness = Spring.StiffnessLow,
                            ),
                        )
                    }
                }
                if (currentDay == 0) {
                    launch {
                        delay(140L)
                        nowLineProgress.animateTo(1f, tween(durationMillis = 520, easing = FastOutSlowInEasing))
                    }
                }
            }

            delay(480L)
            shimmerSweep.snapTo(-0.45f)
            shimmerSweep.animateTo(1.45f, tween(durationMillis = 1050, easing = FastOutSlowInEasing))
            delay(820L)

            val nextDay = 1 - currentDay
            val slideSign = if (nextDay > currentDay) -1f else 1f
            coroutineScope {
                launch {
                    highlightDay.animateTo(
                        targetValue = 2f + nextDay,
                        animationSpec = tween(durationMillis = 420, easing = FastOutSlowInEasing),
                    )
                }
                launch {
                    timelineSlide.animateTo(slideSign * 0.22f, tween(durationMillis = 220, easing = FastOutSlowInEasing))
                }
                launch {
                    timelineAlpha.animateTo(0f, tween(durationMillis = 200, easing = FastOutSlowInEasing))
                }
            }

            currentDay = nextDay
            activeDayIndex = currentDay
            onActiveDayChanged(currentDay)
            cardHydrates.forEach { it.snapTo(0f) }
            nowLineProgress.snapTo(0f)
            timelineSlide.snapTo(-slideSign * 0.22f)

            coroutineScope {
                launch {
                    timelineSlide.animateTo(
                        targetValue = 0f,
                        animationSpec = spring(
                            dampingRatio = 0.86f,
                            stiffness = Spring.StiffnessMediumLow,
                        ),
                    )
                }
                launch {
                    timelineAlpha.animateTo(1f, tween(durationMillis = 240, easing = FastOutSlowInEasing))
                }
            }
        }
    }

    val currentEvents = PreviewDaySchedules[activeDayIndex]
    val hydrateValues = cardHydrates.map { it.value }

    VirtualDeviceViewport(deviceType = deviceType) {
        PreviewAppShell(
            deviceType = deviceType,
            selectedTab = ShellTab.Calendar,
        ) {
            if (wide) {
                Row(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(top = 14.dp, end = 20.dp),
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Column(
                        modifier = Modifier
                            .weight(1.15f)
                            .fillMaxHeight(),
                    ) {
                        RealScaleSegmentedControl(
                            dark = dark,
                            shimmerProgress = shimmerSweep.value,
                        )
                        Spacer(Modifier.height(14.dp))
                        RealScaleDayStrip(
                            dark = dark,
                            highlightPosition = highlightDay.value,
                            shimmerProgress = shimmerSweep.value,
                        )
                        Spacer(Modifier.height(10.dp))
                        RealScaleTimeline(
                            events = currentEvents,
                            palette = palette,
                            dark = dark,
                            hydrates = hydrateValues,
                            nowProgress = nowLineProgress.value,
                            shimmerProgress = shimmerSweep.value,
                            slideFraction = timelineSlide.value,
                            contentAlpha = timelineAlpha.value,
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxWidth(),
                        )
                    }

                    CompleteWideAgendaSidebar(
                        events = currentEvents,
                        palette = palette,
                        dark = dark,
                        hydrates = hydrateValues,
                        shimmerProgress = shimmerSweep.value,
                        contentAlpha = timelineAlpha.value,
                        modifier = Modifier
                            .weight(0.85f)
                            .fillMaxHeight()
                            .padding(bottom = 16.dp),
                    )
                }
            } else {
                Spacer(Modifier.height(14.dp))
                RealScaleSegmentedControl(
                    dark = dark,
                    shimmerProgress = shimmerSweep.value,
                )
                Spacer(Modifier.height(14.dp))
                RealScaleDayStrip(
                    dark = dark,
                    highlightPosition = highlightDay.value,
                    shimmerProgress = shimmerSweep.value,
                )
                Spacer(Modifier.height(10.dp))
                RealScaleTimeline(
                    events = currentEvents,
                    palette = palette,
                    dark = dark,
                    hydrates = hydrateValues,
                    nowProgress = nowLineProgress.value,
                    shimmerProgress = shimmerSweep.value,
                    slideFraction = timelineSlide.value,
                    contentAlpha = timelineAlpha.value,
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth(),
                )
            }
        }
    }
}

@Composable
private fun CompleteWideAgendaSidebar(
    events: List<PreviewScheduleEvent>,
    palette: EventPalette,
    dark: Boolean,
    hydrates: List<Float>,
    shimmerProgress: Float,
    contentAlpha: Float,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(22.dp))
            .background(scheme.surfaceContainerLow)
            .padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        PreviewSkeletonBar(0.32f, 8.dp, scheme.primary.copy(alpha = 0.78f))
        PreviewSkeletonBar(0.62f, 14.dp, scheme.onSurface.copy(alpha = 0.78f))
        Spacer(Modifier.height(4.dp))
        Column(
            modifier = Modifier
                .weight(1f)
                .graphicsLayer { alpha = contentAlpha },
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            events.forEachIndexed { idx, event ->
                val h = hydrates.getOrElse(idx) { 1f }.coerceIn(0f, 1f)
                val swatch = event.swatch(palette)
                val dotColor = lerpColor(scheme.outlineVariant, swatch.accent, h)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .clip(RoundedCornerShape(16.dp))
                        .background(scheme.surfaceContainer)
                        .previewShimmerSheen(shimmerProgress, if (dark) 0.10f else 0.34f)
                        .padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(12.dp)
                            .clip(CircleShape)
                            .background(dotColor),
                    )
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        PreviewSkeletonBar(event.titleFraction, 10.dp, scheme.onSurface.copy(alpha = 0.65f))
                        PreviewSkeletonBar(event.locationFraction, 7.dp, scheme.onSurfaceVariant.copy(alpha = 0.42f))
                    }
                }
            }
        }
    }
}

@Composable
private fun RealScaleSegmentedControl(
    dark: Boolean,
    shimmerProgress: Float,
) {
    val scheme = MaterialTheme.colorScheme
    val containerColor = if (dark) scheme.surfaceContainerHigh else scheme.surfaceContainer
    val indicatorColor = if (dark) scheme.primaryContainer else scheme.primary
    val activeContentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val inactiveContentColor = scheme.onSurfaceVariant
    val locale = currentLocale()

    val labels = listOf(
        stringResource(R.string.calendar_view_day).uppercase(locale),
        stringResource(R.string.calendar_view_week).uppercase(locale),
        stringResource(R.string.calendar_view_month).uppercase(locale),
    )
    val pillWidths = listOf(46.dp, 42.dp, 54.dp)

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp)
            .height(54.dp)
            .clip(RoundedCornerShape(22.dp))
            .background(containerColor)
            .padding(4.dp),
    ) {
        labels.forEachIndexed { index, label ->
            val active = index == 0
            val contentColor = if (active) activeContentColor else inactiveContentColor
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(18.dp))
                    .background(if (active) indicatorColor else Color.Transparent)
                    .padding(horizontal = 4.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(5.dp, Alignment.CenterVertically),
            ) {
                Text(
                    text = label,
                    color = contentColor.copy(alpha = if (active) 0.9f else 0.75f),
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Medium,
                    letterSpacing = 0.4.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Box(
                    modifier = Modifier
                        .width(pillWidths[index])
                        .height(10.dp)
                        .clip(CircleShape)
                        .background(
                            if (active) {
                                activeContentColor.copy(alpha = 0.85f)
                            } else {
                                inactiveContentColor.copy(alpha = 0.28f)
                            },
                        )
                        .previewShimmerSheen(
                            progress = shimmerProgress,
                            alpha = if (active) 0.22f else if (dark) 0.14f else 0.42f,
                        ),
                )
            }
        }
    }
}

@Composable
private fun RealScaleDayStrip(
    dark: Boolean,
    highlightPosition: Float,
    shimmerProgress: Float,
) {
    val scheme = MaterialTheme.colorScheme
    val highlightColor = if (dark) scheme.primaryContainer else scheme.primary
    val activeContentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val locale = currentLocale()
    val weekdayLetters = remember(locale) {
        DayOfWeek.entries.map {
            it.getDisplayName(TextStyle.NARROW_STANDALONE, locale).uppercase(locale)
        }
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp)
            .height(58.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Spacer(Modifier.width(HourGutterWidth))
        BoxWithConstraints(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight(),
            contentAlignment = Alignment.CenterStart,
        ) {
            val density = LocalDensity.current
            val gapDp = 2.dp
            val gapPx = with(density) { gapDp.toPx() }
            val stripPx = constraints.maxWidth.toFloat()
            val cellPx = (stripPx - 6f * gapPx) / 7f
            val cellDp = with(density) { cellPx.toDp() }

            Box(
                modifier = Modifier
                    .width(cellDp)
                    .height(52.dp)
                    .graphicsLayer {
                        translationX = highlightPosition * (cellPx + gapPx)
                    }
                    .clip(CircleShape)
                    .background(highlightColor),
            )

            Row(
                modifier = Modifier.fillMaxSize(),
                horizontalArrangement = Arrangement.spacedBy(gapDp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                weekdayLetters.forEachIndexed { index, letter ->
                    val selectedFraction = (1f - abs(index - highlightPosition)).coerceIn(0f, 1f)
                    val letterColor = lerpColor(
                        scheme.onSurfaceVariant,
                        activeContentColor.copy(alpha = 0.9f),
                        selectedFraction,
                    )
                    val numberPillColor = lerpColor(
                        scheme.onSurface.copy(alpha = if (dark) 0.28f else 0.22f),
                        activeContentColor.copy(alpha = 0.92f),
                        selectedFraction,
                    )

                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .padding(vertical = 4.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(7.dp, Alignment.CenterVertically),
                    ) {
                        Text(
                            text = letter,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Medium,
                            letterSpacing = 0.3.sp,
                            color = letterColor,
                        )
                        Box(
                            modifier = Modifier
                                .width(18.dp)
                                .height(10.dp)
                                .clip(CircleShape)
                                .background(numberPillColor)
                                .previewShimmerSheen(
                                    progress = shimmerProgress,
                                    alpha = if (selectedFraction > 0.5f) 0.20f else if (dark) 0.12f else 0.35f,
                                ),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun RealScaleTimeline(
    events: List<PreviewScheduleEvent>,
    palette: EventPalette,
    dark: Boolean,
    hydrates: List<Float>,
    nowProgress: Float,
    shimmerProgress: Float,
    slideFraction: Float,
    contentAlpha: Float,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val gridColor = scheme.outline.copy(alpha = if (dark) 0.28f else 0.22f)
    val nowColor = scheme.primary

    Row(
        modifier = modifier
            .padding(horizontal = 14.dp)
            .clipToBounds(),
    ) {
        Box(
            modifier = Modifier
                .width(HourGutterWidth)
                .fillMaxHeight(),
        ) {
            for (hour in TimelineFirstHour..TimelineLastHour) {
                val topOffset = TimelineTopInset + HourRowHeight * (hour - TimelineFirstHour) - 7.dp
                Text(
                    text = "%02d".format(hour),
                    color = scheme.onSurfaceVariant.copy(alpha = 0.78f),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .offset(y = topOffset),
                )
            }
        }

        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight()
                .clipToBounds(),
        ) {
            Canvas(modifier = Modifier.fillMaxSize()) {
                val topPx = TimelineTopInset.toPx()
                val hourPx = HourRowHeight.toPx()
                for (hour in TimelineFirstHour..TimelineLastHour) {
                    val y = topPx + (hour - TimelineFirstHour) * hourPx
                    if (y <= size.height) {
                        drawLine(
                            color = gridColor,
                            start = Offset(0f, y),
                            end = Offset(size.width, y),
                            strokeWidth = 1.dp.toPx(),
                        )
                    }
                }
            }

            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer {
                        translationX = slideFraction * size.width
                        alpha = contentAlpha
                    },
            ) {
                events.forEachIndexed { index, event ->
                    val topOffset = TimelineTopInset + HourRowHeight * event.startOffsetHours + 2.dp
                    val cardHeight = HourRowHeight * event.durationHours - 4.dp
                    SkeletonCalendarEventCard(
                        swatch = event.swatch(palette),
                        dark = dark,
                        hydrate = hydrates.getOrElse(index) { 1f },
                        shimmerProgress = shimmerProgress,
                        titleFraction = event.titleFraction,
                        locationFraction = event.locationFraction,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 2.dp)
                            .offset(y = topOffset)
                            .height(cardHeight),
                    )
                }

                if (nowProgress > 0.01f) {
                    Canvas(modifier = Modifier.fillMaxSize()) {
                        val y = TimelineTopInset.toPx() + TodayNowIndicatorOffsetHours * HourRowHeight.toPx()
                        val radius = 4.dp.toPx()
                        val endX = lerp(radius, size.width, nowProgress.coerceIn(0f, 1f))
                        drawLine(
                            color = nowColor,
                            start = Offset(radius, y),
                            end = Offset(endX, y),
                            strokeWidth = 1.8.dp.toPx(),
                        )
                        drawCircle(
                            color = nowColor,
                            radius = radius * nowProgress.coerceIn(0f, 1f),
                            center = Offset(radius, y),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun SkeletonCalendarEventCard(
    swatch: EventColorVariant,
    dark: Boolean,
    hydrate: Float,
    shimmerProgress: Float,
    titleFraction: Float,
    locationFraction: Float,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val h = hydrate.coerceIn(0f, 1f)
    val skeletonBg = if (dark) scheme.surfaceContainerHigh else scheme.surfaceContainer
    val skeletonBar = scheme.onSurfaceVariant.copy(alpha = if (dark) 0.42f else 0.30f)

    val containerColor = lerpColor(skeletonBg, swatch.container, h)
    val barBaseColor = lerpColor(skeletonBar, swatch.onContainer, h)
    val sheenAlpha = lerp(
        if (dark) 0.14f else 0.56f,
        if (dark) 0.07f else 0.24f,
        h,
    )

    Box(
        modifier = modifier
            .graphicsLayer {
                val scale = lerp(0.985f, 1f, hydrate)
                scaleX = scale
                scaleY = scale
            }
            .clip(RoundedCornerShape(8.dp))
            .background(containerColor)
            .previewShimmerSheen(progress = shimmerProgress, alpha = sheenAlpha),
    ) {
        if (h > 0.01f) {
            Box(
                modifier = Modifier
                    .width(3.dp)
                    .fillMaxHeight(h)
                    .background(swatch.accent.copy(alpha = h)),
            )
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(start = 13.dp, end = 12.dp, top = 9.dp, bottom = 9.dp),
        ) {
            PreviewSkeletonBar(
                widthFraction = 0.28f,
                height = 7.dp,
                color = barBaseColor.copy(alpha = lerp(0.50f, 0.44f, h)),
            )
            Spacer(Modifier.height(6.dp))
            PreviewSkeletonBar(
                widthFraction = titleFraction,
                height = 10.dp,
                color = barBaseColor.copy(alpha = lerp(0.70f, 0.78f, h)),
            )
            Spacer(Modifier.height(5.dp))
            PreviewSkeletonBar(
                widthFraction = 0.24f,
                height = 7.dp,
                color = barBaseColor.copy(alpha = lerp(0.42f, 0.36f, h)),
            )
            Spacer(Modifier.weight(1f))
            PreviewSkeletonBar(
                widthFraction = locationFraction,
                height = 7.dp,
                color = barBaseColor.copy(alpha = lerp(0.48f, 0.50f, h)),
            )
        }
    }
}

@OnboardingScreenPreviews
@Composable
private fun CompleteStepPagePreview() {
    OnboardingPreviewTheme {
        CompleteStepPage(
            applySystemBarPadding = false,
            hideInlinePhone = false,
            onPhonePositioned = {},
            onPreviewDayChanged = {},
            onEnterApp = {},
        )
    }
}

/** The first launch's page: only the copy, as the 3D phone is drawn behind it by the screen. */
@OnboardingScreenPreviews
@Composable
private fun Complete3DStepPagePreview() {
    OnboardingPreviewTheme {
        CompleteStepPage(
            applySystemBarPadding = false,
            onEnterApp = {},
            use3D = true,
        )
    }
}

/** The zoom halfway and at the end, where the wordmark takes over before the hand-off. */
@OnboardingScreenPreviews
@Composable
private fun PhoneZoomMidwayPreview() {
    OnboardingPreviewTheme {
        PhoneZoomToAppOverlay(
            phoneBoundsInRoot = Rect(60f, 160f, 1020f, 1700f),
            rootSize = IntSize(1080, 2340),
            zoomProgress = 0.5f,
        ) { CompletePreviewScreen(dayIndex = 0) }
    }
}

@OnboardingScreenPreviews
@Composable
private fun PhoneZoomLandedPreview() {
    OnboardingPreviewTheme {
        PhoneZoomToAppOverlay(
            phoneBoundsInRoot = Rect(60f, 160f, 1020f, 1700f),
            rootSize = IntSize(1080, 2340),
            zoomProgress = 1f,
        ) { CompletePreviewScreen(dayIndex = 0) }
    }
}
