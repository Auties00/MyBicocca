package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Menu
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.core.os.DeviceType
import it.attendance100.mybicocca.core.os.LocalDeviceType
import it.attendance100.mybicocca.ui.component.brand.MyBicoccaWordmark
import it.attendance100.mybicocca.ui.navigation.route.ShellTab
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

internal data class OnboardingDeviceSpec(
    val aspectRatio: Float,
    val virtualWidth: Dp,
    val outerCornerRadius: Dp,
    val innerCornerRadius: Dp,
    val bezelPadding: Dp,
)

@Composable
internal fun rememberOnboardingDeviceSpec(
    deviceType: DeviceType = LocalDeviceType.current,
): OnboardingDeviceSpec {
    val containerSize = LocalWindowInfo.current.containerSize
    val config = LocalConfiguration.current
    val rawAspect = when {
        containerSize.width > 0 && containerSize.height > 0 ->
            containerSize.width.toFloat() / containerSize.height.toFloat()

        config.screenWidthDp > 0 && config.screenHeightDp > 0 ->
            config.screenWidthDp.toFloat() / config.screenHeightDp.toFloat()

        else -> when (deviceType) {
            DeviceType.Phone -> 9f / 20f
            DeviceType.Foldable -> 1f
            DeviceType.Tablet -> 16f / 10f
        }
    }

    return when (deviceType) {
        DeviceType.Phone -> OnboardingDeviceSpec(
            aspectRatio = rawAspect.coerceIn(0.42f, 0.56f),
            virtualWidth = 390.dp,
            outerCornerRadius = 30.dp,
            innerCornerRadius = 25.dp,
            bezelPadding = 5.dp,
        )

        DeviceType.Foldable -> OnboardingDeviceSpec(
            aspectRatio = rawAspect.coerceIn(0.75f, 1.25f),
            virtualWidth = 720.dp,
            outerCornerRadius = 26.dp,
            innerCornerRadius = 21.dp,
            bezelPadding = 5.dp,
        )

        DeviceType.Tablet -> OnboardingDeviceSpec(
            aspectRatio = rawAspect.coerceIn(1.25f, 1.75f),
            virtualWidth = 960.dp,
            outerCornerRadius = 24.dp,
            innerCornerRadius = 19.dp,
            bezelPadding = 5.dp,
        )
    }
}

@Composable
internal fun OnboardingDeviceFrame(
    modifier: Modifier = Modifier,
    frameModifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
    content: @Composable BoxScope.() -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val spec = rememberOnboardingDeviceSpec(deviceType)
    val outerShape = RoundedCornerShape(spec.outerCornerRadius)
    val innerShape = RoundedCornerShape(spec.innerCornerRadius)

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .padding(vertical = 2.dp),
        contentAlignment = Alignment.Center,
    ) {
        val containerAspect = if (maxHeight.value > 0f) maxWidth / maxHeight else spec.aspectRatio
        val sizeModifier = if (containerAspect > spec.aspectRatio) {
            Modifier.fillMaxHeight()
        } else {
            Modifier.fillMaxWidth()
        }

        Box(
            modifier = sizeModifier
                .aspectRatio(spec.aspectRatio)
                .then(frameModifier)
                .shadow(
                    elevation = 14.dp,
                    shape = outerShape,
                    ambientColor = scheme.scrim.copy(alpha = 0.14f),
                    spotColor = scheme.scrim.copy(alpha = 0.18f),
                )
                .clip(outerShape)
                .background(scheme.surfaceContainerHighest)
                .border(1.dp, scheme.outlineVariant.copy(alpha = 0.7f), outerShape)
                .padding(spec.bezelPadding),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .clip(innerShape)
                    .background(scheme.surface),
            ) {
                content()
                // Absorbs stray taps inside non-interactive previews so real app widgets don't fire actions.
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .pointerInput(Unit) {
                            awaitPointerEventScope {
                                while (true) {
                                    awaitPointerEvent().changes.forEach { it.consume() }
                                }
                            }
                        },
                )
            }
        }
    }
}

// Lays out real app composables at native device width and scales around center to fit the frame edge-to-edge.
@Composable
internal fun VirtualDeviceViewport(
    deviceType: DeviceType,
    modifier: Modifier = Modifier,
    backgroundColor: Color = MaterialTheme.colorScheme.surface,
    content: @Composable BoxScope.() -> Unit,
) {
    val spec = rememberOnboardingDeviceSpec(deviceType)

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .background(backgroundColor)
            .clipToBounds(),
        contentAlignment = Alignment.Center,
    ) {
        if (maxWidth <= 0.dp || maxHeight <= 0.dp) return@BoxWithConstraints
        val scale = (maxWidth / spec.virtualWidth).coerceAtLeast(0.05f)
        val virtualHeight = (maxHeight / scale).coerceAtLeast(240.dp)

        Box(
            modifier = Modifier
                .requiredSize(spec.virtualWidth, virtualHeight)
                .graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                    transformOrigin = TransformOrigin.Center
                }
                .background(backgroundColor),
            content = content,
        )
    }
}

@Composable
internal fun PreviewAppShell(
    deviceType: DeviceType,
    selectedTab: ShellTab,
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    val dark = LocalDarkTheme.current
    val scheme = MaterialTheme.colorScheme

    Row(
        modifier = modifier
            .fillMaxSize()
            .background(scheme.surface),
    ) {
        if (deviceType == DeviceType.Tablet) {
            PreviewTabletNavRail(
                selectedTab = selectedTab,
                dark = dark,
            )
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight(),
        ) {
            Spacer(Modifier.height(14.dp))
            PreviewTopSearchBar(dark = dark)
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                content = content,
            )
            if (deviceType != DeviceType.Tablet) {
                PreviewBottomNavBar(
                    selectedTab = selectedTab,
                    dark = dark,
                    compactCluster = deviceType == DeviceType.Foldable,
                )
            }
        }
    }
}

@Composable
internal fun PreviewSubPageShell(
    title: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val scheme = MaterialTheme.colorScheme

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(scheme.surface),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(scheme.surfaceContainer)
                .padding(top = 14.dp, bottom = 12.dp, start = 10.dp, end = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                modifier = Modifier.size(40.dp),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                    contentDescription = null,
                    tint = scheme.onSurface,
                    modifier = Modifier.size(22.dp),
                )
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = title,
                    color = scheme.onSurface,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = (-0.2).sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (subtitle != null) {
                    Text(
                        text = subtitle,
                        color = scheme.onSurfaceVariant,
                        fontSize = 12.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            content = content,
        )
    }
}

@Composable
internal fun PreviewTopSearchBar(
    dark: Boolean,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val brandFill = if (dark) scheme.primaryContainer else scheme.primary
    val brandContent = if (dark) scheme.onPrimaryContainer else scheme.onPrimary

    Surface(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp)
            .height(56.dp),
        shape = RoundedCornerShape(32.dp),
        color = scheme.surfaceContainerHigh,
    ) {
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                modifier = Modifier.size(40.dp),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Outlined.Search,
                    contentDescription = null,
                    tint = scheme.onSurface,
                    modifier = Modifier.size(24.dp),
                )
            }
            Box(
                modifier = Modifier.weight(1f),
                contentAlignment = Alignment.Center,
            ) {
                MyBicoccaWordmark(fontSize = 21.sp)
            }
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(brandFill),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Outlined.Person,
                    contentDescription = null,
                    tint = brandContent,
                    modifier = Modifier.size(22.dp),
                )
            }
        }
    }
}

@Composable
internal fun PreviewBottomNavBar(
    selectedTab: ShellTab,
    dark: Boolean,
    compactCluster: Boolean,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val indicatorColor = if (dark) scheme.primaryContainer else scheme.primary
    val selectedIconColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(80.dp)
            .background(scheme.surfaceContainer),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            modifier = if (compactCluster) {
                Modifier
                    .width(420.dp)
                    .fillMaxHeight()
                    .padding(horizontal = 8.dp)
            } else {
                Modifier
                    .fillMaxSize()
                    .padding(horizontal = 4.dp)
            },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ShellTab.entries.forEach { tab ->
                val selected = tab == selectedTab
                Column(
                    modifier = Modifier.weight(1f),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(width = 64.dp, height = 32.dp)
                            .clip(CircleShape)
                            .background(if (selected) indicatorColor else Color.Transparent),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = tab.icon,
                            contentDescription = null,
                            tint = if (selected) selectedIconColor else scheme.onSurfaceVariant,
                            modifier = Modifier.size(24.dp),
                        )
                    }
                    Text(
                        text = stringResource(tab.labelRes),
                        color = if (selected) scheme.onSurface else scheme.onSurfaceVariant,
                        fontSize = 12.sp,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

@Composable
internal fun PreviewTabletNavRail(
    selectedTab: ShellTab,
    dark: Boolean,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val indicatorColor = if (dark) scheme.primaryContainer else scheme.primary
    val selectedIconColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary

    Column(
        modifier = modifier
            .width(84.dp)
            .fillMaxHeight()
            .background(scheme.surfaceContainer)
            .padding(vertical = 18.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        Icon(
            imageVector = Icons.Outlined.Menu,
            contentDescription = null,
            tint = scheme.onSurfaceVariant,
            modifier = Modifier.size(24.dp),
        )
        Spacer(Modifier.height(6.dp))
        ShellTab.entries.forEach { tab ->
            val selected = tab == selectedTab
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(width = 56.dp, height = 32.dp)
                        .clip(CircleShape)
                        .background(if (selected) indicatorColor else Color.Transparent),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = tab.icon,
                        contentDescription = null,
                        tint = if (selected) selectedIconColor else scheme.onSurfaceVariant,
                        modifier = Modifier.size(22.dp),
                    )
                }
                Text(
                    text = stringResource(tab.labelRes),
                    color = if (selected) scheme.onSurface else scheme.onSurfaceVariant,
                    fontSize = 11.sp,
                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
internal fun PreviewSkeletonBar(
    widthFraction: Float,
    height: Dp,
    color: Color,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .fillMaxWidth(widthFraction)
            .height(height)
            .clip(CircleShape)
            .background(color),
    )
}

internal fun Modifier.previewShimmerSheen(
    progress: Float,
    alpha: Float,
): Modifier = drawWithContent {
    drawContent()
    if (alpha > 0.005f && progress in -0.45f..1.45f) {
        val bandWidth = size.width * 0.65f
        val centerX = progress * size.width
        drawRect(
            brush = Brush.linearGradient(
                colors = listOf(
                    Color.Transparent,
                    Color.White.copy(alpha = alpha),
                    Color.Transparent,
                ),
                start = Offset(centerX - bandWidth / 2f, 0f),
                end = Offset(centerX + bandWidth / 2f, size.height * 0.45f),
            ),
        )
    }
}

@OnboardingPartPreviews
@Composable
private fun DeviceFramePreview() {
    OnboardingPreviewTheme(fillScreen = false) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(520.dp)
                .padding(16.dp),
            contentAlignment = Alignment.Center,
        ) {
            OnboardingDeviceFrame {
                VirtualDeviceViewport(deviceType = DeviceType.Phone) {
                    Text("MyBicocca", modifier = Modifier.align(Alignment.Center))
                }
            }
        }
    }
}
