package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.domain.model.elearning.course.CourseFilter
import it.attendance100.mybicocca.ui.navigation.route.ShellTab
import it.attendance100.mybicocca.ui.screen.calendar.component.CalendarSegmentedControl
import it.attendance100.mybicocca.ui.screen.calendar.component.DayEventsLayer
import it.attendance100.mybicocca.ui.screen.calendar.component.DayStrip
import it.attendance100.mybicocca.ui.screen.calendar.component.HourGutterColumn
import it.attendance100.mybicocca.ui.screen.calendar.component.TimelineGutterWidth
import it.attendance100.mybicocca.ui.screen.calendar.component.WeekEventsLayer
import it.attendance100.mybicocca.ui.screen.calendar.component.timelineHeightFor
import it.attendance100.mybicocca.ui.screen.calendar.state.CalendarViewMode
import it.attendance100.mybicocca.ui.screen.calendar.theme.ProvideEventPalette
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import kotlinx.coroutines.delay
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import androidx.compose.material.icons.Icons
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.toShape
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned

/**
 * The first screen: what MyBicocca is, over a live mockup of the calendar; adding an account asks
 * for another account instead ([addingAccount]). The mockup's device frame is where the app
 * shrinks to and grows from when an account is added, so [onPhonePositioned] reports it and
 * [hidePhone] hides it while the zoom draws it on top; its slides wait for the zoom to end.
 */
@Composable
internal fun WelcomeStepPage(
    applySystemBarPadding: Boolean,
    onStart: () -> Unit,
    modifier: Modifier = Modifier,
    addingAccount: Boolean = false,
    hidePhone: Boolean = false,
    onPhonePositioned: (LayoutCoordinates) -> Unit = {},
    onSlideChanged: (Int) -> Unit = {},
) {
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
        WelcomeStepPage(applySystemBarPadding = false, onStart = {}, addingAccount = true)
    }
}
