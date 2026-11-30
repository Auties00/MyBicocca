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
    val virtualMinHeight: Dp,
    val outerCornerRadius: Dp,
    val innerCornerRadius: Dp,
    val bezelPadding: Dp,
)

internal fun onboardingDeviceSpec(deviceType: DeviceType): OnboardingDeviceSpec = when (deviceType) {
    DeviceType.Phone -> OnboardingDeviceSpec(
        aspectRatio = 9f / 18f,
        virtualWidth = 390.dp,
        virtualMinHeight = 640.dp,
        outerCornerRadius = 30.dp,
        innerCornerRadius = 25.dp,
        bezelPadding = 5.dp,
    )

    DeviceType.Foldable -> OnboardingDeviceSpec(
        aspectRatio = 1f,
        virtualWidth = 680.dp,
        virtualMinHeight = 560.dp,
        outerCornerRadius = 26.dp,
        innerCornerRadius = 21.dp,
        bezelPadding = 5.dp,
    )

    DeviceType.Tablet -> OnboardingDeviceSpec(
        aspectRatio = 16f / 10f,
        virtualWidth = 960.dp,
        virtualMinHeight = 540.dp,
        outerCornerRadius = 24.dp,
        innerCornerRadius = 19.dp,
        bezelPadding = 5.dp,
    )
}

@Composable
internal fun OnboardingDeviceFrame(
    modifier: Modifier = Modifier,
    frameModifier: Modifier = Modifier,
    deviceType: DeviceType = LocalDeviceType.current,
    content: @Composable BoxScope.() -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val spec = onboardingDeviceSpec(deviceType)
    val outerShape = RoundedCornerShape(spec.outerCornerRadius)
    val innerShape = RoundedCornerShape(spec.innerCornerRadius)

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .padding(vertical = 4.dp),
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
                content = content,
            )
        }
    }
}

// Lays out interior vector previews at native app width/density and scales uniformly into any frame size.
@Composable
internal fun VirtualDeviceViewport(
    deviceType: DeviceType,
    modifier: Modifier = Modifier,
    backgroundColor: Color = MaterialTheme.colorScheme.surface,
    content: @Composable BoxScope.() -> Unit,
) {
    val spec = onboardingDeviceSpec(deviceType)

    BoxWithConstraints(
        modifier = modifier
            .fillMaxSize()
            .background(backgroundColor)
            .clipToBounds(),
        contentAlignment = Alignment.TopCenter,
    ) {
        val scale = (maxWidth / spec.virtualWidth).coerceAtLeast(0.1f)
        val virtualHeight = (maxHeight / scale).coerceAtLeast(spec.virtualMinHeight)

        Box(
            modifier = Modifier
                .requiredSize(spec.virtualWidth, virtualHeight)
                .graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                    transformOrigin = TransformOrigin(0.5f, 0f)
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
                .padding(top = 12.dp, bottom = 10.dp, start = 12.dp, end = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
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
            Text(
                text = title,
                color = scheme.onSurface,
                fontSize = 18.sp,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = (-0.2).sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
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
