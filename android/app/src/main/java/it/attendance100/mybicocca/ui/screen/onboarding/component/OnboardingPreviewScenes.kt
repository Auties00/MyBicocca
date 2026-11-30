package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.outlined.AcUnit
import androidx.compose.material.icons.outlined.Calculate
import androidx.compose.material.icons.outlined.EventSeat
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.Power
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Wifi
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.FavoriteBorder
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.ui.navigation.route.ShellTab
import it.attendance100.mybicocca.ui.screen.calendar.theme.DarkEventPalette
import it.attendance100.mybicocca.ui.screen.calendar.theme.EventColorVariant
import it.attendance100.mybicocca.ui.screen.calendar.theme.LightEventPalette
import it.attendance100.mybicocca.ui.theme.BadgeCardColorDark
import it.attendance100.mybicocca.ui.theme.BadgeCardColorLight
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import java.time.DayOfWeek
import java.time.format.TextStyle
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
internal fun WelcomePreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val slides = remember { listOf(ShellTab.Calendar, ShellTab.Elearning, ShellTab.Map) }
    var slideIndex by remember { mutableIntStateOf(0) }

    LaunchedEffect(Unit) {
        while (true) {
            delay(2600L)
            slideIndex = (slideIndex + 1) % slides.size
        }
    }

    val activeTab = slides[slideIndex]

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewAppShell(
                deviceType = deviceType,
                selectedTab = activeTab,
            ) {
                AnimatedContent(
                    targetState = activeTab,
                    transitionSpec = {
                        (slideInHorizontally(tween(420, easing = FastOutSlowInEasing)) { it / 3 } +
                            fadeIn(tween(340))) togetherWith
                            (slideOutHorizontally(tween(360, easing = FastOutSlowInEasing)) { -it / 3 } +
                                fadeOut(tween(260)))
                    },
                    label = "welcome_tab_showcase",
                    modifier = Modifier.fillMaxSize(),
                ) { tab ->
                    when (tab) {
                        ShellTab.Calendar -> WelcomeCalendarSlide(wide = deviceType != DeviceType.Phone)
                        ShellTab.Elearning -> ElearningTabContent(
                            wide = deviceType != DeviceType.Phone,
                            favoritesOnly = false,
                            shimmerProgress = -1f,
                            starPop = 1f,
                        )

                        ShellTab.Map -> WelcomeMapSlide(wide = deviceType != DeviceType.Phone)
                        ShellTab.Registry -> WelcomeCalendarSlide(wide = deviceType != DeviceType.Phone)
                    }
                }
            }
        }
    }
}

@Composable
private fun WelcomeCalendarSlide(wide: Boolean) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val palette = if (dark) DarkEventPalette else LightEventPalette
    val brandFill = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val locale = currentLocale()
    val weekdays = remember(locale) {
        DayOfWeek.entries.map { it.getDisplayName(TextStyle.NARROW_STANDALONE, locale).uppercase(locale) }
    }

    val cards = remember(palette) {
        listOf(
            Triple(palette.inProgress, 0.68f, 0.42f),
            Triple(palette.variants[5], 0.76f, 0.48f),
            Triple(palette.appointment, 0.58f, 0.36f),
        )
    }

    Row(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp, vertical = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight(),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .clip(RoundedCornerShape(20.dp))
                    .background(if (dark) scheme.surfaceContainerHigh else scheme.surfaceContainer)
                    .padding(4.dp),
            ) {
                listOf(
                    stringResource(R.string.calendar_view_day).uppercase(locale),
                    stringResource(R.string.calendar_view_week).uppercase(locale),
                    stringResource(R.string.calendar_view_month).uppercase(locale),
                ).forEachIndexed { index, label ->
                    val active = index == 0
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxHeight()
                            .clip(RoundedCornerShape(16.dp))
                            .background(if (active) brandFill else Color.Transparent),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
                    ) {
                        Text(
                            text = label,
                            fontSize = 9.sp,
                            fontWeight = FontWeight.Medium,
                            color = (if (active) brandContent else scheme.onSurfaceVariant).copy(alpha = 0.85f),
                            maxLines = 1,
                        )
                        Box(
                            modifier = Modifier
                                .width(38.dp)
                                .height(8.dp)
                                .clip(CircleShape)
                                .background(
                                    if (active) brandContent.copy(alpha = 0.9f)
                                    else scheme.onSurfaceVariant.copy(alpha = 0.25f),
                                ),
                        )
                    }
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Spacer(Modifier.width(30.dp))
                weekdays.forEachIndexed { idx, letter ->
                    val active = idx == 3
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxHeight()
                            .clip(CircleShape)
                            .background(if (active) brandFill else Color.Transparent),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(5.dp, Alignment.CenterVertically),
                    ) {
                        Text(
                            text = letter,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Medium,
                            color = if (active) brandContent.copy(alpha = 0.9f) else scheme.onSurfaceVariant,
                        )
                        Box(
                            modifier = Modifier
                                .width(15.dp)
                                .height(8.dp)
                                .clip(CircleShape)
                                .background(
                                    if (active) brandContent
                                    else scheme.onSurface.copy(alpha = 0.24f),
                                ),
                        )
                    }
                }
            }

            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                cards.forEachIndexed { idx, (swatch, titleFrac, locFrac) ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(
                            text = "%02d".format(9 + idx * 2),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            color = scheme.onSurfaceVariant.copy(alpha = 0.72f),
                            modifier = Modifier.width(24.dp),
                        )
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxHeight()
                                .clip(RoundedCornerShape(8.dp))
                                .background(swatch.container),
                        ) {
                            Box(
                                modifier = Modifier
                                    .width(3.dp)
                                    .fillMaxHeight()
                                    .background(swatch.accent),
                            )
                            Column(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(start = 13.dp, end = 12.dp, top = 10.dp, bottom = 10.dp),
                            ) {
                                PreviewSkeletonBar(0.28f, 7.dp, swatch.onContainer.copy(alpha = 0.42f))
                                Spacer(Modifier.height(7.dp))
                                PreviewSkeletonBar(titleFrac, 11.dp, swatch.onContainer.copy(alpha = 0.78f))
                                Spacer(Modifier.weight(1f))
                                PreviewSkeletonBar(locFrac, 7.dp, swatch.onContainer.copy(alpha = 0.48f))
                            }
                        }
                    }
                }
            }
        }

        if (wide) {
            Column(
                modifier = Modifier
                    .weight(0.85f)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(20.dp))
                    .background(scheme.surfaceContainerLow)
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                PreviewSkeletonBar(0.32f, 8.dp, scheme.primary.copy(alpha = 0.75f))
                PreviewSkeletonBar(0.62f, 13.dp, scheme.onSurface.copy(alpha = 0.75f))
                Spacer(Modifier.height(2.dp))
                cards.forEach { (swatch, titleFrac, locFrac) ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f)
                            .clip(RoundedCornerShape(14.dp))
                            .background(scheme.surfaceContainer)
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(12.dp)
                                .clip(CircleShape)
                                .background(swatch.accent),
                        )
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            PreviewSkeletonBar(titleFrac, 9.dp, scheme.onSurface.copy(alpha = 0.65f))
                            PreviewSkeletonBar(locFrac, 7.dp, scheme.onSurfaceVariant.copy(alpha = 0.40f))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun WelcomeMapSlide(wide: Boolean) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val infinite = rememberInfiniteTransition(label = "welcome_map_pulse")
    val ripple by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1800, easing = FastOutSlowInEasing), RepeatMode.Restart),
        label = "pin_ripple",
    )

    val mapBg = if (dark) Color(0xFF141114) else Color(0xFFF3EFEF)
    val parkColor = if (dark) Color(0xFF12281F) else Color(0xFFD9EEDF)
    val roadColor = if (dark) Color(0xFF282024) else Color(0xFFFFFFFF)
    val buildingColor = if (dark) Color(0xFF312428) else Color(0xFFE3D7D9)
    val highlightBuilding = if (dark) scheme.primaryContainer else scheme.primary.copy(alpha = 0.22f)

    Box(
        modifier = Modifier
            .fillMaxSize()
            .padding(top = 12.dp)
            .clipToBounds(),
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            drawRect(mapBg)

            // Campus green lawns
            drawRoundRect(
                color = parkColor,
                topLeft = Offset(size.width * 0.06f, size.height * 0.08f),
                size = Size(size.width * 0.34f, size.height * 0.24f),
                cornerRadius = CornerRadius(26.dp.toPx()),
            )
            drawRoundRect(
                color = parkColor,
                topLeft = Offset(size.width * 0.64f, size.height * 0.34f),
                size = Size(size.width * 0.30f, size.height * 0.26f),
                cornerRadius = CornerRadius(24.dp.toPx()),
            )

            // Main campus avenues
            val roadStroke = 18.dp.toPx()
            drawLine(
                color = roadColor,
                start = Offset(size.width * 0.28f, 0f),
                end = Offset(size.width * 0.42f, size.height),
                strokeWidth = roadStroke,
            )
            drawLine(
                color = roadColor,
                start = Offset(0f, size.height * 0.42f),
                end = Offset(size.width, size.height * 0.30f),
                strokeWidth = roadStroke * 0.85f,
            )
            drawLine(
                color = roadColor,
                start = Offset(size.width * 0.72f, 0f),
                end = Offset(size.width * 0.56f, size.height),
                strokeWidth = roadStroke * 0.7f,
            )

            // Campus buildings
            drawRoundRect(
                color = buildingColor,
                topLeft = Offset(size.width * 0.12f, size.height * 0.14f),
                size = Size(size.width * 0.16f, size.height * 0.14f),
                cornerRadius = CornerRadius(12.dp.toPx()),
            )
            drawRoundRect(
                color = highlightBuilding,
                topLeft = Offset(size.width * 0.44f, size.height * 0.12f),
                size = Size(size.width * 0.22f, size.height * 0.16f),
                cornerRadius = CornerRadius(14.dp.toPx()),
            )
            drawRoundRect(
                color = buildingColor,
                topLeft = Offset(size.width * 0.10f, size.height * 0.48f),
                size = Size(size.width * 0.20f, size.height * 0.14f),
                cornerRadius = CornerRadius(12.dp.toPx()),
            )
            drawRoundRect(
                color = buildingColor,
                topLeft = Offset(size.width * 0.52f, size.height * 0.44f),
                size = Size(size.width * 0.18f, size.height * 0.14f),
                cornerRadius = CornerRadius(12.dp.toPx()),
            )

            // Pulsing pin radar
            val pinCenter = Offset(size.width * 0.55f, size.height * 0.20f)
            drawCircle(
                color = scheme.primary.copy(alpha = (1f - ripple) * 0.38f),
                radius = lerp(16.dp.toPx(), 54.dp.toPx(), ripple),
                center = pinCenter,
            )
            drawCircle(
                color = scheme.primary,
                radius = 12.dp.toPx(),
                center = pinCenter,
            )
            drawCircle(
                color = Color.White,
                radius = 5.dp.toPx(),
                center = pinCenter,
            )
        }

        // Building pins
        Box(
            modifier = Modifier
                .align(Alignment.TopStart)
                .offset(x = 64.dp, y = 104.dp)
                .size(28.dp)
                .clip(CircleShape)
                .background(scheme.primaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = Icons.Outlined.LocationOn,
                contentDescription = null,
                tint = scheme.onPrimaryContainer,
                modifier = Modifier.size(17.dp),
            )
        }

        // Peeking Edifici bottom sheet
        Column(
            modifier = Modifier
                .align(if (wide) Alignment.BottomEnd else Alignment.BottomCenter)
                .then(
                    if (wide) Modifier.fillMaxWidth(0.46f).padding(end = 16.dp)
                    else Modifier.fillMaxWidth(),
                )
                .clip(RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp))
                .background(scheme.surfaceContainerLow)
                .padding(horizontal = 18.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(
                modifier = Modifier
                    .align(Alignment.CenterHorizontally)
                    .width(36.dp)
                    .height(4.dp)
                    .clip(CircleShape)
                    .background(scheme.outlineVariant),
            )
            listOf("U6", "U7", "U14").forEachIndexed { idx, code ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(scheme.surfaceContainerHigh)
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(32.dp)
                            .clip(CircleShape)
                            .background(if (idx == 0) scheme.primary else scheme.primaryContainer),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = code,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (idx == 0) scheme.onPrimary else scheme.onPrimaryContainer,
                        )
                    }
                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(5.dp),
                    ) {
                        PreviewSkeletonBar(0.62f - idx * 0.08f, 9.dp, scheme.onSurface.copy(alpha = 0.65f))
                        PreviewSkeletonBar(0.40f, 6.dp, scheme.onSurfaceVariant.copy(alpha = 0.42f))
                    }
                }
            }
        }
    }
}

@Composable
internal fun Esse3PreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val wide = deviceType != DeviceType.Phone

    val progressAnim = remember { Animatable(0f) }
    val chartAnim = remember { Animatable(0f) }
    val shimmerAnim = remember { Animatable(-0.5f) }

    LaunchedEffect(Unit) {
        while (true) {
            progressAnim.snapTo(0f)
            chartAnim.snapTo(0f)
            shimmerAnim.snapTo(-0.45f)

            coroutineScope {
                launch {
                    shimmerAnim.animateTo(1.45f, tween(950, easing = LinearEasing))
                }
                launch {
                    delay(180L)
                    progressAnim.animateTo(1f, spring(dampingRatio = 0.82f, stiffness = Spring.StiffnessLow))
                }
                launch {
                    delay(320L)
                    chartAnim.animateTo(1f, tween(1150, easing = FastOutSlowInEasing))
                }
            }

            delay(1850L)
            shimmerAnim.snapTo(-0.45f)
            shimmerAnim.animateTo(1.45f, tween(950, easing = FastOutSlowInEasing))
            delay(850L)
        }
    }

    val barFill = progressAnim.value.coerceIn(0f, 1f)
    val chartDraw = chartAnim.value.coerceIn(0f, 1f)
    val shimmer = shimmerAnim.value

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewSubPageShell(title = stringResource(R.string.screen_title_profile)) {
                if (wide) {
                    Row(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(20.dp),
                        horizontalArrangement = Arrangement.spacedBy(20.dp),
                    ) {
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxHeight(),
                            verticalArrangement = Arrangement.spacedBy(16.dp),
                        ) {
                            Esse3StudentBadgeCard(dark = dark, shimmerProgress = shimmer)
                            Esse3StatsGrid(barFill = barFill, dark = dark)
                        }
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .fillMaxHeight(),
                            verticalArrangement = Arrangement.spacedBy(16.dp),
                        ) {
                            Esse3GradeChartCard(
                                chartProgress = chartDraw,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .weight(1f),
                            )
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(20.dp))
                                    .background(scheme.surfaceContainerLow)
                                    .padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                listOf("30L", "28", "29").forEachIndexed { idx, grade ->
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(width = 42.dp, height = 28.dp)
                                                .clip(RoundedCornerShape(10.dp))
                                                .background(scheme.primaryContainer),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Text(
                                                text = grade,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = scheme.onPrimaryContainer,
                                            )
                                        }
                                        PreviewSkeletonBar(
                                            widthFraction = 0.72f - idx * 0.1f,
                                            height = 9.dp,
                                            color = scheme.onSurface.copy(alpha = 0.55f),
                                        )
                                    }
                                }
                            }
                        }
                    }
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 20.dp, vertical = 16.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        Esse3StudentBadgeCard(dark = dark, shimmerProgress = shimmer)
                        Esse3StatsGrid(barFill = barFill, dark = dark)
                        Esse3GradeChartCard(
                            chartProgress = chartDraw,
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Esse3StudentBadgeCard(
    dark: Boolean,
    shimmerProgress: Float,
) {
    val cardBase = if (dark) BadgeCardColorDark else BadgeCardColorLight
    val cardDeep = if (dark) Color(0xFF5D0620) else Color(0xFFB50E3F)

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .aspectRatio(1.68f)
            .clip(RoundedCornerShape(22.dp))
            .background(Brush.linearGradient(listOf(cardDeep, cardBase)))
            .previewShimmerSheen(progress = shimmerProgress, alpha = 0.22f),
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            // Subtle architectural diagonal square watermark matching real badge
            rotate(degrees = 10f, pivot = Offset(size.width * 0.78f, size.height * 0.65f)) {
                drawRoundRect(
                    color = Color.White.copy(alpha = 0.10f),
                    topLeft = Offset(size.width * 0.54f, size.height * 0.34f),
                    size = Size(size.width * 0.48f, size.width * 0.48f),
                    cornerRadius = CornerRadius(18.dp.toPx()),
                    style = Stroke(width = 18.dp.toPx()),
                )
            }

            // Metallic gold EMV chip
            val chipLeft = size.width * 0.10f
            val chipTop = size.height * 0.40f
            val chipW = 42.dp.toPx()
            val chipH = 32.dp.toPx()
            drawRoundRect(
                color = Color(0xFFE6BE53),
                topLeft = Offset(chipLeft, chipTop),
                size = Size(chipW, chipH),
                cornerRadius = CornerRadius(6.dp.toPx()),
            )
            val lineColor = Color(0xFF8C6B1D).copy(alpha = 0.65f)
            drawLine(lineColor, Offset(chipLeft + chipW * 0.35f, chipTop), Offset(chipLeft + chipW * 0.35f, chipTop + chipH), 1.2.dp.toPx())
            drawLine(lineColor, Offset(chipLeft + chipW * 0.65f, chipTop), Offset(chipLeft + chipW * 0.65f, chipTop + chipH), 1.2.dp.toPx())
            drawLine(lineColor, Offset(chipLeft, chipTop + chipH * 0.5f), Offset(chipLeft + chipW, chipTop + chipH * 0.5f), 1.2.dp.toPx())

            // Contactless wave arcs
            val waveCenter = Offset(chipLeft + chipW + 12.dp.toPx(), chipTop + chipH * 0.5f)
            for (i in 1..3) {
                val r = i * 6.5.dp.toPx()
                drawArc(
                    color = Color.White.copy(alpha = 0.85f),
                    startAngle = -42f,
                    sweepAngle = 84f,
                    useCenter = false,
                    topLeft = Offset(waveCenter.x - r, waveCenter.y - r),
                    size = Size(r * 2f, r * 2f),
                    style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round),
                )
            }
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 20.dp, vertical = 18.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(horizontalAlignment = Alignment.End) {
                    Text(
                        text = "Università degli Studi",
                        color = Color.White.copy(alpha = 0.85f),
                        fontSize = 11.sp,
                    )
                    Text(
                        text = "MyBicocca",
                        color = Color.White,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth(0.46f)
                        .height(11.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.92f)),
                )
                Box(
                    modifier = Modifier
                        .fillMaxWidth(0.24f)
                        .height(8.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.65f)),
                )
            }
        }
    }
}

@Composable
private fun Esse3StatsGrid(
    barFill: Float,
    dark: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    val brandFill = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Esse3StatValueTile(
                value = "27,8",
                accentFill = brandFill,
                accentContent = brandContent,
                modifier = Modifier.weight(1f),
            )
            Esse3StatValueTile(
                value = "28,1",
                accentFill = brandFill,
                accentContent = brandContent,
                modifier = Modifier.weight(1f),
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Esse3ProgressTile(
                value = "12/21",
                progress = 0.57f * barFill,
                fillColor = scheme.primary,
                modifier = Modifier.weight(1f),
            )
            Esse3ProgressTile(
                value = "96/180",
                progress = 0.53f * barFill,
                fillColor = scheme.primary,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun Esse3StatValueTile(
    value: String,
    accentFill: Color,
    accentContent: Color,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(18.dp))
            .background(scheme.surfaceContainerLow)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        PreviewSkeletonBar(0.68f, 7.dp, scheme.onSurfaceVariant.copy(alpha = 0.42f))
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = value,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
            )
            Box(
                modifier = Modifier
                    .size(28.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(accentFill),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Outlined.Calculate,
                    contentDescription = null,
                    tint = accentContent,
                    modifier = Modifier.size(16.dp),
                )
            }
        }
    }
}

@Composable
private fun Esse3ProgressTile(
    value: String,
    progress: Float,
    fillColor: Color,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(18.dp))
            .background(scheme.surfaceContainerLow)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        PreviewSkeletonBar(0.62f, 7.dp, scheme.onSurfaceVariant.copy(alpha = 0.42f))
        Text(
            text = value,
            fontSize = 20.sp,
            fontWeight = FontWeight.Bold,
            color = scheme.onSurface,
        )
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(7.dp)
                .clip(CircleShape)
                .background(scheme.surfaceContainerHighest),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(progress.coerceIn(0f, 1f))
                    .fillMaxHeight()
                    .clip(CircleShape)
                    .background(fillColor),
            )
        }
    }
}

@Composable
private fun Esse3GradeChartCard(
    chartProgress: Float,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val points = remember { listOf(0.55f, 0.45f, 0.22f, 0.88f, 0.72f, 0.48f, 0.78f) }

    Column(
        modifier = modifier
            .clip(RoundedCornerShape(20.dp))
            .background(scheme.surfaceContainerLow)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PreviewSkeletonBar(0.38f, 10.dp, scheme.onSurface.copy(alpha = 0.72f))
            Text(
                text = "30L",
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = scheme.primary,
            )
        }
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
        ) {
            val topPad = 10.dp.toPx()
            val bottomPad = 10.dp.toPx()
            val chartH = (size.height - topPad - bottomPad).coerceAtLeast(1f)

            for (i in 0..2) {
                val y = topPad + chartH * (i / 2f)
                drawLine(
                    color = scheme.outlineVariant.copy(alpha = 0.55f),
                    start = Offset(0f, y),
                    end = Offset(size.width, y),
                    strokeWidth = 1.dp.toPx(),
                )
            }

            if (chartProgress <= 0.01f) return@Canvas

            val totalSegments = points.size - 1
            val exactSeg = chartProgress * totalSegments
            val coords = mutableListOf<Offset>()
            for (i in points.indices) {
                val x = size.width * (i.toFloat() / totalSegments)
                val y = topPad + chartH * (1f - points[i])
                if (i.toFloat() <= exactSeg) {
                    coords += Offset(x, y)
                } else if (i - 1 < exactSeg) {
                    val prevX = size.width * ((i - 1).toFloat() / totalSegments)
                    val prevY = topPad + chartH * (1f - points[i - 1])
                    val frac = exactSeg - (i - 1)
                    coords += Offset(lerp(prevX, x, frac), lerp(prevY, y, frac))
                    break
                } else {
                    break
                }
            }

            if (coords.size >= 2) {
                val linePath = Path().apply {
                    moveTo(coords.first().x, coords.first().y)
                    for (i in 1 until coords.size) lineTo(coords[i].x, coords[i].y)
                }
                val fillPath = Path().apply {
                    addPath(linePath)
                    lineTo(coords.last().x, topPad + chartH)
                    lineTo(coords.first().x, topPad + chartH)
                    close()
                }
                drawPath(
                    path = fillPath,
                    brush = Brush.verticalGradient(
                        colors = listOf(scheme.primary.copy(alpha = 0.28f), Color.Transparent),
                        startY = topPad,
                        endY = topPad + chartH,
                    ),
                )
                drawPath(
                    path = linePath,
                    color = scheme.primary,
                    style = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round),
                )
                coords.forEach { pt ->
                    drawCircle(color = scheme.surface, radius = 5.dp.toPx(), center = pt)
                    drawCircle(color = scheme.primary, radius = 3.5.dp.toPx(), center = pt)
                }
            }
        }
    }
}

@Composable
internal fun ElearningPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    var favoritesOnly by remember { mutableStateOf(false) }
    val shimmerAnim = remember { Animatable(-0.5f) }
    val starPop = remember { Animatable(1f) }

    LaunchedEffect(Unit) {
        while (true) {
            favoritesOnly = false
            shimmerAnim.snapTo(-0.45f)
            shimmerAnim.animateTo(1.45f, tween(950, easing = LinearEasing))
            delay(1300L)

            favoritesOnly = true
            starPop.snapTo(0.72f)
            starPop.animateTo(1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessMedium))
            shimmerAnim.snapTo(-0.45f)
            shimmerAnim.animateTo(1.45f, tween(900, easing = FastOutSlowInEasing))
            delay(1500L)
        }
    }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewAppShell(
                deviceType = deviceType,
                selectedTab = ShellTab.Elearning,
            ) {
                ElearningTabContent(
                    wide = deviceType != DeviceType.Phone,
                    favoritesOnly = favoritesOnly,
                    shimmerProgress = shimmerAnim.value,
                    starPop = starPop.value,
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ElearningTabContent(
    wide: Boolean,
    favoritesOnly: Boolean,
    shimmerProgress: Float,
    starPop: Float,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val palette = if (dark) DarkEventPalette else LightEventPalette
    val brandFill = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary

    val courses = remember(palette) {
        listOf(
            CoursePreviewSpec("2025/26", palette.inProgress, true, 0.72f, true),
            CoursePreviewSpec("2025/26", palette.variants[7], true, 0.64f, false),
            CoursePreviewSpec("2025/26", palette.exam, false, 0.56f, true),
        )
    }

    Row(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 18.dp, vertical = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight(),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                listOf("Tutti", "Preferiti", "1° anno", "2° anno").forEachIndexed { idx, label ->
                    val selected = (idx == 0 && !favoritesOnly) || (idx == 1 && favoritesOnly)
                    val bg by animateColorAsState(
                        targetValue = if (selected) brandFill else scheme.surfaceContainerHigh,
                        label = "elearning_chip_bg_$idx",
                    )
                    val fg by animateColorAsState(
                        targetValue = if (selected) brandContent else scheme.onSurfaceVariant,
                        label = "elearning_chip_fg_$idx",
                    )
                    Box(
                        modifier = Modifier
                            .height(34.dp)
                            .clip(if (selected) CircleShape else RoundedCornerShape(10.dp))
                            .background(bg)
                            .padding(horizontal = 14.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = label,
                            color = fg,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                        )
                    }
                }
            }

            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                courses.forEachIndexed { idx, course ->
                    val emphasized = !favoritesOnly || course.starred
                    val alpha = if (emphasized) 1f else 0.36f
                    val decorShape = when (idx) {
                        0 -> MaterialShapes.Sunny.toShape()
                        1 -> MaterialShapes.Clover4Leaf.toShape()
                        else -> MaterialShapes.SoftBurst.toShape()
                    }
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .graphicsLayer { this.alpha = alpha },
                    ) {
                        Box(
                            modifier = Modifier
                                .padding(start = 14.dp)
                                .clip(RoundedCornerShape(topStart = 10.dp, topEnd = 10.dp))
                                .background(course.swatch.accent)
                                .padding(horizontal = 12.dp, vertical = 4.dp),
                        ) {
                            Text(
                                text = course.year,
                                color = Color.White,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(18.dp))
                                .background(course.swatch.container)
                                .previewShimmerSheen(progress = shimmerProgress, alpha = if (dark) 0.10f else 0.30f),
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(78.dp)
                                    .clipToBounds(),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .align(Alignment.BottomEnd)
                                        .offset(x = 18.dp, y = 18.dp)
                                        .size(86.dp)
                                        .clip(decorShape)
                                        .background(course.swatch.accent.copy(alpha = 0.16f)),
                                )
                                Row(
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .padding(horizontal = 16.dp, vertical = 14.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                                ) {
                                    Column(
                                        modifier = Modifier.weight(1f),
                                        verticalArrangement = Arrangement.spacedBy(8.dp),
                                    ) {
                                        PreviewSkeletonBar(course.titleFrac, 12.dp, course.swatch.onContainer.copy(alpha = 0.80f))
                                        PreviewSkeletonBar(0.42f, 8.dp, course.swatch.onContainer.copy(alpha = 0.45f))
                                    }
                                    Icon(
                                        imageVector = Icons.Rounded.Star,
                                        contentDescription = null,
                                        tint = if (course.starred) Color(0xFFF59E0B) else course.swatch.onContainer.copy(alpha = 0.25f),
                                        modifier = Modifier
                                            .size(22.dp)
                                            .scale(if (course.starred) starPop else 1f),
                                    )
                                }
                            }
                            if (course.hasDeadline) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .background(scheme.surfaceContainerLowest.copy(alpha = if (dark) 0.40f else 0.72f))
                                        .padding(horizontal = 16.dp, vertical = 10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    PreviewSkeletonBar(0.50f, 7.dp, scheme.onSurface.copy(alpha = 0.55f))
                                    Box(
                                        modifier = Modifier
                                            .size(width = 48.dp, height = 7.dp)
                                            .clip(CircleShape)
                                            .background(scheme.primary.copy(alpha = 0.75f)),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        if (wide) {
            Column(
                modifier = Modifier
                    .weight(0.9f)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(22.dp))
                    .background(scheme.surfaceContainerLow)
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(140.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .background(palette.variants[7].container),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        modifier = Modifier
                            .size(54.dp)
                            .clip(CircleShape)
                            .background(palette.variants[7].accent),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.PlayArrow,
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(30.dp),
                        )
                    }
                }
                PreviewSkeletonBar(0.68f, 12.dp, scheme.onSurface.copy(alpha = 0.75f))
                PreviewSkeletonBar(0.45f, 8.dp, scheme.onSurfaceVariant.copy(alpha = 0.45f))
                Spacer(Modifier.height(4.dp))
                repeat(3) { idx ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(scheme.surfaceContainerHigh)
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(28.dp)
                                .clip(CircleShape)
                                .background(palette.variants[7].accent.copy(alpha = 0.22f)),
                        )
                        PreviewSkeletonBar(0.65f - idx * 0.1f, 8.dp, scheme.onSurface.copy(alpha = 0.55f))
                    }
                }
            }
        }
    }
}

private data class CoursePreviewSpec(
    val year: String,
    val swatch: EventColorVariant,
    val starred: Boolean,
    val titleFrac: Float,
    val hasDeadline: Boolean,
)

@Composable
internal fun AffluencesPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val wide = deviceType != DeviceType.Phone

    val barsAnim = remember { Animatable(0f) }
    var booked by remember { mutableStateOf(false) }

    val infinite = rememberInfiniteTransition(label = "affluences_live")
    val livePulse by infinite.animateFloat(
        initialValue = 0.92f,
        targetValue = 1.08f,
        animationSpec = infiniteRepeatable(tween(1100, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "live_bar_pulse",
    )

    LaunchedEffect(Unit) {
        while (true) {
            booked = false
            barsAnim.snapTo(0f)
            barsAnim.animateTo(1f, spring(dampingRatio = 0.80f, stiffness = Spring.StiffnessLow))
            delay(1450L)
            booked = true
            delay(1500L)
        }
    }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewSubPageShell(title = stringResource(R.string.onboarding_service_affluences)) {
                if (wide) {
                    Row(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(20.dp),
                        horizontalArrangement = Arrangement.spacedBy(20.dp),
                    ) {
                        Column(
                            modifier = Modifier
                                .weight(0.95f)
                                .fillMaxHeight(),
                            verticalArrangement = Arrangement.spacedBy(14.dp),
                        ) {
                            AffluencesBookshelfHero(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .weight(1f),
                            )
                            AffluencesAmenityRow()
                            AffluencesStatusRow()
                        }
                        Column(
                            modifier = Modifier
                                .weight(1.05f)
                                .fillMaxHeight(),
                            verticalArrangement = Arrangement.spacedBy(14.dp),
                        ) {
                            AffluencesOccupancyChartCard(
                                barsProgress = barsAnim.value,
                                livePulse = livePulse,
                                dark = dark,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .weight(1f),
                            )
                            AffluencesBookCtaPill(booked = booked, dark = dark)
                        }
                    }
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 20.dp, vertical = 14.dp),
                        verticalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        AffluencesBookshelfHero(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(168.dp),
                        )
                        AffluencesAmenityRow()
                        AffluencesOccupancyChartCard(
                            barsProgress = barsAnim.value,
                            livePulse = livePulse,
                            dark = dark,
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f),
                        )
                        AffluencesStatusRow()
                        AffluencesBookCtaPill(booked = booked, dark = dark)
                    }
                }
            }
        }
    }
}

@Composable
private fun AffluencesBookshelfHero(modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val woodFrame = if (dark) Color(0xFF7A5330) else Color(0xFFC18C54)
    val woodInner = if (dark) Color(0xFF4A311B) else Color(0xFF9C6D3D)

    Box(
        modifier = modifier
            .clip(RoundedCornerShape(22.dp))
            .background(scheme.surfaceContainerLow),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(
            modifier = Modifier
                .fillMaxHeight(0.84f)
                .aspectRatio(1.05f),
        ) {
            val frameStroke = 8.dp.toPx()
            val w = size.width
            val h = size.height

            // Outer bookshelf cabinet
            drawRoundRect(
                color = woodInner,
                topLeft = Offset(w * 0.08f, h * 0.04f),
                size = Size(w * 0.84f, h * 0.88f),
                cornerRadius = CornerRadius(12.dp.toPx()),
            )
            drawRoundRect(
                color = woodFrame,
                topLeft = Offset(w * 0.08f, h * 0.04f),
                size = Size(w * 0.84f, h * 0.88f),
                cornerRadius = CornerRadius(12.dp.toPx()),
                style = Stroke(width = frameStroke),
            )

            // 2 interior shelves
            val shelf1Y = h * 0.34f
            val shelf2Y = h * 0.63f
            val shelf3Y = h * 0.90f
            drawLine(woodFrame, Offset(w * 0.08f, shelf1Y), Offset(w * 0.92f, shelf1Y), frameStroke * 0.8f)
            drawLine(woodFrame, Offset(w * 0.08f, shelf2Y), Offset(w * 0.92f, shelf2Y), frameStroke * 0.8f)

            val bookColors1 = listOf(
                Color(0xFFDC2626), Color(0xFF2563EB), Color(0xFFEAB308),
                Color(0xFF16A34A), Color(0xFFEA580C), Color(0xFFE2E8F0),
            )
            val bookW = w * 0.085f
            val gap = 2.dp.toPx()

            // Shelf 1 books + tiny plant
            bookColors1.forEachIndexed { i, color ->
                val bh = h * (0.20f + (i % 3) * 0.025f)
                drawRoundRect(
                    color = color,
                    topLeft = Offset(w * 0.14f + i * (bookW + gap), shelf1Y - bh - 3.dp.toPx()),
                    size = Size(bookW, bh),
                    cornerRadius = CornerRadius(3.dp.toPx()),
                )
            }
            // Tiny potted plant on shelf 1 right
            drawRoundRect(
                color = Color(0xFFB45309),
                topLeft = Offset(w * 0.74f, shelf1Y - h * 0.10f - 3.dp.toPx()),
                size = Size(w * 0.10f, h * 0.10f),
                cornerRadius = CornerRadius(3.dp.toPx()),
            )
            drawCircle(
                color = Color(0xFF22C55E),
                radius = w * 0.055f,
                center = Offset(w * 0.79f, shelf1Y - h * 0.14f),
            )

            // Shelf 2 books with one leaning crimson book
            val bookColors2 = listOf(Color(0xFF16A34A), Color(0xFF0284C7), Color(0xFFF1F5F9), Color(0xFFEA580C))
            bookColors2.forEachIndexed { i, color ->
                val bh = h * (0.21f - (i % 2) * 0.02f)
                drawRoundRect(
                    color = color,
                    topLeft = Offset(w * 0.14f + i * (bookW + gap), shelf2Y - bh - 3.dp.toPx()),
                    size = Size(bookW, bh),
                    cornerRadius = CornerRadius(3.dp.toPx()),
                )
            }
            rotate(degrees = -18f, pivot = Offset(w * 0.56f, shelf2Y - 4.dp.toPx())) {
                drawRoundRect(
                    color = scheme.primary,
                    topLeft = Offset(w * 0.52f, shelf2Y - h * 0.22f),
                    size = Size(bookW, h * 0.21f),
                    cornerRadius = CornerRadius(3.dp.toPx()),
                )
            }
            drawRoundRect(
                color = Color(0xFFEAB308),
                topLeft = Offset(w * 0.70f, shelf2Y - h * 0.21f - 3.dp.toPx()),
                size = Size(bookW, h * 0.21f),
                cornerRadius = CornerRadius(3.dp.toPx()),
            )
            drawRoundRect(
                color = Color(0xFFDC2626),
                topLeft = Offset(w * 0.70f + bookW + gap, shelf2Y - h * 0.19f - 3.dp.toPx()),
                size = Size(bookW, h * 0.19f),
                cornerRadius = CornerRadius(3.dp.toPx()),
            )

            // Shelf 3 books + horizontal stack
            val bookColors3 = listOf(Color(0xFFEAB308), Color(0xFFDC2626), Color(0xFF16A34A), Color(0xFF0284C7), Color(0xFF7C3AED))
            bookColors3.forEachIndexed { i, color ->
                val bh = h * (0.19f + (i % 2) * 0.025f)
                drawRoundRect(
                    color = color,
                    topLeft = Offset(w * 0.14f + i * (bookW + gap), shelf3Y - bh - 4.dp.toPx()),
                    size = Size(bookW, bh),
                    cornerRadius = CornerRadius(3.dp.toPx()),
                )
            }
            drawRoundRect(
                color = Color(0xFF2563EB),
                topLeft = Offset(w * 0.64f, shelf3Y - h * 0.07f - 4.dp.toPx()),
                size = Size(w * 0.22f, h * 0.06f),
                cornerRadius = CornerRadius(3.dp.toPx()),
            )
            drawRoundRect(
                color = Color(0xFFEA580C),
                topLeft = Offset(w * 0.66f, shelf3Y - h * 0.135f - 4.dp.toPx()),
                size = Size(w * 0.19f, h * 0.055f),
                cornerRadius = CornerRadius(3.dp.toPx()),
            )
        }
    }
}

@Composable
private fun AffluencesAmenityRow() {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        listOf(
            Icons.Outlined.Wifi,
            Icons.Outlined.Power,
            Icons.Outlined.AcUnit,
            Icons.AutoMirrored.Outlined.MenuBook,
        ).forEach { icon ->
            Row(
                modifier = Modifier
                    .weight(1f)
                    .height(34.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(scheme.surfaceContainerHigh)
                    .padding(horizontal = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = scheme.onSurfaceVariant,
                    modifier = Modifier.size(16.dp),
                )
                PreviewSkeletonBar(0.55f, 6.dp, scheme.onSurfaceVariant.copy(alpha = 0.40f))
            }
        }
    }
}

@Composable
private fun AffluencesOccupancyChartCard(
    barsProgress: Float,
    livePulse: Float,
    dark: Boolean,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val barHeights = remember {
        listOf(0.22f, 0.34f, 0.56f, 0.72f, 0.80f, 0.76f, 0.62f, 0.58f, 0.74f, 0.82f, 0.88f, 0.80f, 0.68f, 0.56f, 0.42f, 0.28f)
    }
    val liveIndex = 3
    val liveColor = scheme.primary

    Column(
        modifier = modifier
            .clip(RoundedCornerShape(20.dp))
            .background(scheme.surfaceContainerLow)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(10.dp)
                        .scale(livePulse)
                        .clip(CircleShape)
                        .background(liveColor),
                )
                Text(
                    text = "Live",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = liveColor,
                )
            }
            Box(
                modifier = Modifier
                    .width(74.dp)
                    .height(26.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(scheme.surfaceContainerHigh),
                contentAlignment = Alignment.Center,
            ) {
                PreviewSkeletonBar(0.62f, 7.dp, scheme.onSurfaceVariant.copy(alpha = 0.45f))
            }
        }

        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
        ) {
            val count = barHeights.size
            val slotW = size.width / count
            val barW = slotW * 0.58f
            val topReserve = 24.dp.toPx()
            val maxBarH = (size.height - topReserve).coerceAtLeast(1f)
            val dash = PathEffect.dashPathEffect(floatArrayOf(6f, 6f), 0f)

            barHeights.forEachIndexed { idx, frac ->
                val animatedH = maxBarH * frac * barsProgress.coerceIn(0f, 1f)
                val x = idx * slotW + (slotW - barW) / 2f
                val y = size.height - animatedH
                val isLive = idx == liveIndex

                if (isLive && barsProgress > 0.3f) {
                    drawLine(
                        color = scheme.onSurfaceVariant.copy(alpha = 0.55f),
                        start = Offset(x + barW / 2f, 6.dp.toPx()),
                        end = Offset(x + barW / 2f, y - 4.dp.toPx()),
                        strokeWidth = 1.5.dp.toPx(),
                        pathEffect = dash,
                    )
                }

                drawRoundRect(
                    color = if (isLive) liveColor else scheme.outlineVariant.copy(alpha = if (dark) 0.72f else 0.85f),
                    topLeft = Offset(x, y),
                    size = Size(barW, animatedH),
                    cornerRadius = CornerRadius(barW / 2f),
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            listOf("09:00", "12:00", "15:00", "18:00", "21:00").forEach { hour ->
                Text(
                    text = hour,
                    fontSize = 10.sp,
                    color = scheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun AffluencesStatusRow() {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(scheme.surfaceContainerLow)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            modifier = Modifier
                .size(10.dp)
                .clip(CircleShape)
                .background(Color(0xFF16A34A)),
        )
        PreviewSkeletonBar(0.42f, 8.dp, scheme.onSurface.copy(alpha = 0.65f))
        Spacer(Modifier.weight(1f))
        PreviewSkeletonBar(0.24f, 7.dp, scheme.onSurfaceVariant.copy(alpha = 0.42f))
    }
}

@Composable
private fun AffluencesBookCtaPill(
    booked: Boolean,
    dark: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    val brandFill = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val bg by animateColorAsState(
        targetValue = if (booked) Color(0xFF16A34A) else brandFill,
        label = "affluences_cta_bg",
    )

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(48.dp)
            .clip(CircleShape)
            .background(bg),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
    ) {
        Icon(
            imageVector = if (booked) Icons.Rounded.Check else Icons.Outlined.EventSeat,
            contentDescription = null,
            tint = if (booked) Color.White else brandContent,
            modifier = Modifier.size(20.dp),
        )
        Box(
            modifier = Modifier
                .width(108.dp)
                .height(10.dp)
                .clip(CircleShape)
                .background((if (booked) Color.White else brandContent).copy(alpha = 0.90f)),
        )
    }
}

@Composable
internal fun MensaPreviewScene(
    modifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
) {
    val dark = LocalDarkTheme.current
    val wide = deviceType != DeviceType.Phone

    var selectedCategory by remember { mutableIntStateOf(0) }
    var favoritedDish by remember { mutableIntStateOf(0) }

    LaunchedEffect(Unit) {
        while (true) {
            selectedCategory = 0
            favoritedDish = 0
            delay(1700L)
            selectedCategory = 1
            favoritedDish = 1
            delay(1700L)
            selectedCategory = 2
            favoritedDish = 2
            delay(1700L)
        }
    }

    OnboardingDeviceFrame(deviceType = deviceType, modifier = modifier) {
        VirtualDeviceViewport(deviceType = deviceType) {
            PreviewSubPageShell(title = stringResource(R.string.onboarding_service_mensa)) {
                if (wide) {
                    Row(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(20.dp),
                        horizontalArrangement = Arrangement.spacedBy(20.dp),
                    ) {
                        Column(
                            modifier = Modifier
                                .weight(0.95f)
                                .fillMaxHeight(),
                            verticalArrangement = Arrangement.spacedBy(16.dp),
                        ) {
                            MensaMenuPricingCard(dark = dark)
                            MensaCategoryStrip(selectedCategory = selectedCategory, dark = dark)
                        }
                        MensaDishGrid(
                            selectedCategory = selectedCategory,
                            favoritedDish = favoritedDish,
                            modifier = Modifier
                                .weight(1.05f)
                                .fillMaxHeight(),
                        )
                    }
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 20.dp, vertical = 14.dp),
                        verticalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        MensaMenuPricingCard(dark = dark)
                        MensaCategoryStrip(selectedCategory = selectedCategory, dark = dark)
                        MensaDishGrid(
                            selectedCategory = selectedCategory,
                            favoritedDish = favoritedDish,
                            modifier = Modifier
                                .fillMaxWidth()
                                .weight(1f),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun MensaMenuPricingCard(dark: Boolean) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(scheme.surfaceContainerLow)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        listOf("6,60 €", "7,50 €", "8,00 €").forEachIndexed { idx, price ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    PreviewSkeletonBar(0.68f - idx * 0.08f, 9.dp, scheme.onSurface.copy(alpha = 0.70f))
                    PreviewSkeletonBar(0.48f, 6.dp, scheme.onSurfaceVariant.copy(alpha = 0.42f))
                }
                Box(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(if (dark) scheme.primaryContainer else scheme.primaryContainer.copy(alpha = 0.85f))
                        .padding(horizontal = 10.dp, vertical = 5.dp),
                ) {
                    Text(
                        text = price,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = scheme.onPrimaryContainer,
                    )
                }
            }
        }
    }
}

@Composable
private fun MensaCategoryStrip(
    selectedCategory: Int,
    dark: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    val dishAccents = remember {
        listOf(
            Color(0xFFD81648),
            Color(0xFFEAB308),
            Color(0xFF92400E),
            Color(0xFF22C55E),
        )
    }

    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        repeat(4) { idx ->
            val selected = idx == selectedCategory
            val bg by animateColorAsState(
                targetValue = if (selected) scheme.primaryContainer else scheme.surfaceContainerLow,
                label = "mensa_cat_$idx",
            )
            Column(
                modifier = Modifier.weight(1f),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(56.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .background(bg),
                    contentAlignment = Alignment.Center,
                ) {
                    if (idx == 0) {
                        Icon(
                            imageVector = Icons.Outlined.Restaurant,
                            contentDescription = null,
                            tint = if (selected) scheme.onPrimaryContainer else scheme.onSurfaceVariant,
                            modifier = Modifier.size(24.dp),
                        )
                    } else {
                        MiniPlateGraphic(
                            sauceColor = dishAccents[idx],
                            dark = dark,
                            modifier = Modifier.size(38.dp),
                        )
                    }
                }
                PreviewSkeletonBar(
                    widthFraction = 0.64f,
                    height = 6.dp,
                    color = if (selected) scheme.onSurface.copy(alpha = 0.78f) else scheme.onSurfaceVariant.copy(alpha = 0.35f),
                )
            }
        }
    }
}

@Composable
private fun MensaDishGrid(
    selectedCategory: Int,
    favoritedDish: Int,
    modifier: Modifier = Modifier,
) {
    val dark = LocalDarkTheme.current
    val dishes = remember(selectedCategory) {
        when (selectedCategory) {
            1 -> listOf(
                DishPreviewSpec(Color(0xFFDC2626), Color(0xFF16A34A), 0.78f),
                DishPreviewSpec(Color(0xFFEA580C), Color(0xFFF59E0B), 0.64f),
                DishPreviewSpec(Color(0xFF16A34A), Color(0xFF16A34A), 0.72f),
                DishPreviewSpec(Color(0xFFEAB308), Color(0xFFF59E0B), 0.58f),
            )

            2 -> listOf(
                DishPreviewSpec(Color(0xFF22C55E), Color(0xFF16A34A), 0.70f),
                DishPreviewSpec(Color(0xFF10B981), Color(0xFF16A34A), 0.66f),
                DishPreviewSpec(Color(0xFFDC2626), Color(0xFFF59E0B), 0.74f),
                DishPreviewSpec(Color(0xFF92400E), Color(0xFFF59E0B), 0.62f),
            )

            else -> listOf(
                DishPreviewSpec(Color(0xFFDC2626), Color(0xFF16A34A), 0.76f),
                DishPreviewSpec(Color(0xFF92400E), Color(0xFFF59E0B), 0.66f),
                DishPreviewSpec(Color(0xFFEA580C), Color(0xFF16A34A), 0.70f),
                DishPreviewSpec(Color(0xFF22C55E), Color(0xFF16A34A), 0.62f),
            )
        }
    }

    Column(
        modifier = modifier,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            MensaDishCard(
                spec = dishes[0],
                favorited = favoritedDish == 0,
                dark = dark,
                modifier = Modifier.weight(1f).fillMaxHeight(),
            )
            MensaDishCard(
                spec = dishes[1],
                favorited = favoritedDish == 1,
                dark = dark,
                modifier = Modifier.weight(1f).fillMaxHeight(),
            )
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            MensaDishCard(
                spec = dishes[2],
                favorited = favoritedDish == 2,
                dark = dark,
                modifier = Modifier.weight(1f).fillMaxHeight(),
            )
            MensaDishCard(
                spec = dishes[3],
                favorited = favoritedDish == 3,
                dark = dark,
                modifier = Modifier.weight(1f).fillMaxHeight(),
            )
        }
    }
}

private data class DishPreviewSpec(
    val sauceColor: Color,
    val nutritionDot: Color,
    val titleFrac: Float,
)

@Composable
private fun MensaDishCard(
    spec: DishPreviewSpec,
    favorited: Boolean,
    dark: Boolean,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val heartColor by animateColorAsState(
        targetValue = if (favorited) scheme.primary else scheme.onSurfaceVariant.copy(alpha = 0.45f),
        label = "dish_heart_color",
    )

    Column(
        modifier = modifier
            .clip(RoundedCornerShape(20.dp))
            .background(scheme.surfaceContainerLow)
            .padding(12.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
        ) {
            MiniPlateGraphic(
                sauceColor = spec.sauceColor,
                dark = dark,
                modifier = Modifier
                    .align(Alignment.Center)
                    .size(72.dp),
            )
            Icon(
                imageVector = if (favorited) Icons.Rounded.Favorite else Icons.Rounded.FavoriteBorder,
                contentDescription = null,
                tint = heartColor,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .size(18.dp),
            )
        }
        Spacer(Modifier.height(8.dp))
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            PreviewSkeletonBar(spec.titleFrac, 9.dp, scheme.onSurface.copy(alpha = 0.72f))
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(7.dp)
                        .clip(CircleShape)
                        .background(spec.nutritionDot),
                )
                PreviewSkeletonBar(0.45f, 6.dp, scheme.onSurfaceVariant.copy(alpha = 0.45f))
            }
        }
    }
}

@Composable
private fun MiniPlateGraphic(
    sauceColor: Color,
    dark: Boolean,
    modifier: Modifier = Modifier,
) {
    val plateOuter = if (dark) Color(0xFF3E3537) else Color(0xFFFFFFFF)
    val plateRim = if (dark) Color(0xFF52474A) else Color(0xFFE7DFDF)
    val baseFill = if (dark) Color(0xFF4A3D31) else Color(0xFFF6E7BE)

    Canvas(modifier = modifier) {
        val r = size.minDimension / 2f
        val c = Offset(size.width / 2f, size.height / 2f)
        drawCircle(color = plateOuter, radius = r, center = c)
        drawCircle(color = plateRim, radius = r * 0.84f, center = c, style = Stroke(width = 2.dp.toPx()))
        drawCircle(color = baseFill, radius = r * 0.68f, center = c)
        drawCircle(color = sauceColor.copy(alpha = 0.88f), radius = r * 0.42f, center = c)
        drawCircle(color = Color(0xFF22C55E), radius = r * 0.12f, center = Offset(c.x + r * 0.14f, c.y - r * 0.12f))
    }
}
