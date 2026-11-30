package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material.icons.outlined.PlayCircle
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.ui.component.brand.MyBicoccaWordmark
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingUiState
import it.attendance100.mybicocca.ui.screen.onboarding.ServiceConnectionState
import kotlinx.coroutines.delay

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CompleteStepPage(
    state: OnboardingUiState,
    applySystemBarPadding: Boolean,
    hideInlinePhone: Boolean,
    onPhonePositioned: (LayoutCoordinates) -> Unit,
    onOkay: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme

    OnboardingUnifiedStepLayout(
        applySystemBarPadding = applySystemBarPadding,
        hero = {
            OnboardingMiniPhoneFrame(
                phoneModifier = Modifier
                    .onGloballyPositioned(onPhonePositioned)
                    .alpha(if (hideInlinePhone) 0f else 1f),
            ) {
                CompletePhoneScreenContent(
                    state = state,
                    animateEntrance = true,
                )
            }
        },
        copy = {
            Text(
                text = stringResource(R.string.onboarding_complete_title),
                style = MaterialTheme.typography.headlineSmallEmphasized,
                fontWeight = FontWeight.Bold,
                color = scheme.onSurface,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(8.dp))
            Text(
                text = stringResource(R.string.onboarding_complete_body),
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Medium,
                color = scheme.onSurface,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 340.dp),
            )
            Spacer(Modifier.height(6.dp))
            Text(
                text = stringResource(R.string.onboarding_complete_feedback_note),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 340.dp),
            )
        },
        bottomActions = {
            OnboardingSegmentedActionRow(
                primaryText = stringResource(R.string.onboarding_complete_cta),
                primaryTestTag = OnboardingTestTags.COMPLETE_ENTER,
                onPrimaryClick = onOkay,
            )
        },
        modifier = modifier,
    )
}

@Composable
internal fun PhoneZoomToAppOverlay(
    state: OnboardingUiState,
    phoneBoundsInRoot: Rect,
    rootSize: IntSize,
    zoomProgress: Float,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val density = LocalDensity.current

    if (phoneBoundsInRoot.width <= 0f || phoneBoundsInRoot.height <= 0f ||
        rootSize.width <= 0 || rootSize.height <= 0
    ) {
        return
    }

    val startCx = phoneBoundsInRoot.left + phoneBoundsInRoot.width / 2f
    val startCy = phoneBoundsInRoot.top + phoneBoundsInRoot.height / 2f
    val endCx = rootSize.width / 2f
    val endCy = rootSize.height / 2f

    // Overshoot slightly past 100% so the 5.dp bezel expands completely outside the viewport edges.
    val targetScale = maxOf(
        rootSize.width / phoneBoundsInRoot.width,
        rootSize.height / phoneBoundsInRoot.height,
    ) * 1.08f

    val scale = lerp(1f, targetScale, zoomProgress)
    val cx = lerp(startCx, endCx, zoomProgress)
    val cy = lerp(startCy, endCy, zoomProgress)
    val translateX = cx - phoneBoundsInRoot.width / 2f
    val translateY = cy - phoneBoundsInRoot.height / 2f

    val phoneWidthDp = with(density) { phoneBoundsInRoot.width.toDp() }
    val phoneHeightDp = with(density) { phoneBoundsInRoot.height.toDp() }
    val cardsAlpha = 1f - ((zoomProgress - 0.30f) / 0.42f).coerceIn(0f, 1f)
    val landingAlpha = ((zoomProgress - 0.68f) / 0.32f).coerceIn(0f, 1f)

    val outerShape = RoundedCornerShape(30.dp)
    val innerShape = RoundedCornerShape(25.dp)

    Box(modifier = modifier.fillMaxSize()) {
        Box(
            modifier = Modifier
                .size(phoneWidthDp, phoneHeightDp)
                .graphicsLayer {
                    translationX = translateX
                    translationY = translateY
                    scaleX = scale
                    scaleY = scale
                    transformOrigin = TransformOrigin.Center
                }
                .shadow(
                    elevation = 14.dp,
                    shape = outerShape,
                    ambientColor = scheme.scrim.copy(alpha = 0.14f),
                    spotColor = scheme.scrim.copy(alpha = 0.18f),
                )
                .clip(outerShape)
                .background(scheme.surfaceContainerHighest)
                .border(1.dp, scheme.outlineVariant.copy(alpha = 0.7f), outerShape)
                .padding(5.dp),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .clip(innerShape)
                    .background(scheme.surface),
            ) {
                Box(modifier = Modifier.fillMaxSize().alpha(cardsAlpha)) {
                    CompletePhoneScreenContent(
                        state = state,
                        animateEntrance = false,
                    )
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
                MyBicoccaWordmark(
                    fontSize = 34.sp,
                    fontWeight = FontWeight.Bold,
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CompletePhoneScreenContent(
    state: OnboardingUiState,
    animateEntrance: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    val infinite = rememberInfiniteTransition(label = "complete_status_pulse")
    val checkPulse by infinite.animateFloat(
        initialValue = 0.94f,
        targetValue = 1.06f,
        animationSpec = infiniteRepeatable(tween(1500, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "complete_check_pulse",
    )

    val platforms = listOf(
        PlatformStatusItem(
            name = stringResource(R.string.onboarding_service_esse3),
            connected = state.esse3State == ServiceConnectionState.Connected,
            icon = Icons.Outlined.School,
            shape = MaterialShapes.Cookie9Sided.toShape(),
            accentBg = scheme.primaryContainer,
            accentFg = scheme.onPrimaryContainer,
        ),
        PlatformStatusItem(
            name = stringResource(R.string.onboarding_service_elearning),
            connected = state.elearningState == ServiceConnectionState.Connected,
            icon = Icons.Outlined.PlayCircle,
            shape = MaterialShapes.Clover4Leaf.toShape(),
            accentBg = scheme.secondaryContainer,
            accentFg = scheme.onSecondaryContainer,
        ),
        PlatformStatusItem(
            name = stringResource(R.string.onboarding_service_affluences),
            connected = state.affluencesState == ServiceConnectionState.Connected,
            icon = Icons.Outlined.LocalLibrary,
            shape = MaterialShapes.SoftBurst.toShape(),
            accentBg = scheme.tertiaryContainer,
            accentFg = scheme.onTertiaryContainer,
        ),
        PlatformStatusItem(
            name = stringResource(R.string.onboarding_service_mensa),
            connected = state.mensaState == ServiceConnectionState.Connected,
            icon = Icons.Outlined.Restaurant,
            shape = MaterialShapes.Sunny.toShape(),
            accentBg = scheme.primaryContainer,
            accentFg = scheme.onPrimaryContainer,
        ),
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 10.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Surface(
            shape = CircleShape,
            color = scheme.surfaceContainerHigh,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Box(
                    modifier = Modifier
                        .size(7.dp)
                        .clip(CircleShape)
                        .background(scheme.primary.copy(alpha = 0.7f)),
                )
                MyBicoccaWordmark(
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                )
                Box(
                    modifier = Modifier
                        .size(14.dp)
                        .clip(CircleShape)
                        .background(scheme.primaryContainer),
                )
            }
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .padding(vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
        ) {
            platforms.forEachIndexed { index, item ->
                AnimatedMiniPlatformCard(
                    item = item,
                    index = index,
                    animateEntrance = animateEntrance,
                    checkPulse = checkPulse,
                )
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(scheme.surfaceContainerLow)
                .padding(horizontal = 10.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.SpaceEvenly,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(width = 24.dp, height = 8.dp)
                    .clip(CircleShape)
                    .background(scheme.primaryContainer),
            )
            repeat(3) {
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(scheme.surfaceContainerHighest),
                )
            }
        }
    }
}

private data class PlatformStatusItem(
    val name: String,
    val connected: Boolean,
    val icon: ImageVector,
    val shape: Shape,
    val accentBg: Color,
    val accentFg: Color,
)

@Composable
private fun AnimatedMiniPlatformCard(
    item: PlatformStatusItem,
    index: Int,
    animateEntrance: Boolean,
    checkPulse: Float,
) {
    val scheme = MaterialTheme.colorScheme
    val progress = remember { Animatable(if (animateEntrance) 0f else 1f) }

    LaunchedEffect(animateEntrance) {
        if (animateEntrance) {
            delay(140L + index * 110L)
            progress.animateTo(
                targetValue = 1f,
                animationSpec = spring(
                    dampingRatio = Spring.DampingRatioMediumBouncy,
                    stiffness = Spring.StiffnessLow,
                ),
            )
        }
    }

    val p = progress.value
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = if (item.connected) scheme.surfaceContainerLow else scheme.surfaceContainerLowest,
        tonalElevation = if (item.connected) 1.dp else 0.dp,
        modifier = Modifier
            .fillMaxWidth()
            .graphicsLayer {
                alpha = p.coerceIn(0f, 1f)
                val s = lerp(0.86f, 1f, p)
                scaleX = s
                scaleY = s
                translationY = (1f - p) * 20f
            },
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(26.dp)
                    .clip(item.shape)
                    .background(if (item.connected) item.accentBg else scheme.surfaceContainerHigh),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = item.icon,
                    contentDescription = null,
                    tint = if (item.connected) item.accentFg else scheme.onSurfaceVariant,
                    modifier = Modifier.size(14.dp),
                )
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = item.name,
                    fontSize = 10.sp,
                    lineHeight = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = if (item.connected) scheme.onSurface else scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = if (item.connected) {
                        stringResource(R.string.onboarding_status_connected)
                    } else {
                        stringResource(R.string.onboarding_status_later)
                    },
                    fontSize = 8.sp,
                    lineHeight = 10.sp,
                    color = if (item.connected) scheme.primary else scheme.onSurfaceVariant.copy(alpha = 0.7f),
                    maxLines = 1,
                )
            }
            if (item.connected) {
                Box(
                    modifier = Modifier
                        .scale(checkPulse)
                        .size(16.dp)
                        .clip(CircleShape)
                        .background(scheme.primary),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Check,
                        contentDescription = null,
                        tint = scheme.onPrimary,
                        modifier = Modifier.size(10.dp),
                    )
                }
            } else {
                Box(
                    modifier = Modifier
                        .size(14.dp)
                        .clip(CircleShape)
                        .border(1.5.dp, scheme.outlineVariant, CircleShape),
                )
            }
        }
    }
}
