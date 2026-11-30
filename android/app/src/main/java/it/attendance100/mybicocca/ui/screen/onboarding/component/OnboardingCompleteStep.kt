package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import com.valentinilk.shimmer.ShimmerBounds
import com.valentinilk.shimmer.rememberShimmer
import com.valentinilk.shimmer.shimmer
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.ui.component.brand.MyBicoccaWordmark
import it.attendance100.mybicocca.ui.component.shimmer.ShimmerBox
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags
import kotlinx.coroutines.delay

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CompleteStepPage(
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
                CompleteSkeletonHomeScreen(animateEntrance = true)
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
            Spacer(Modifier.height(10.dp))
            Text(
                text = stringResource(R.string.onboarding_complete_feedback_note),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 360.dp),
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
    val contentAlpha = 1f - ((zoomProgress - 0.35f) / 0.42f).coerceIn(0f, 1f)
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
                Box(modifier = Modifier.fillMaxSize().alpha(contentAlpha)) {
                    CompleteSkeletonHomeScreen(animateEntrance = false)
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

@Composable
private fun CompleteSkeletonHomeScreen(
    animateEntrance: Boolean,
) {
    val scheme = MaterialTheme.colorScheme
    val shimmerInstance = rememberShimmer(shimmerBounds = ShimmerBounds.View)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 10.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // Mini MyBicocca top search bar matching the first-page Home/Calendar shell.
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
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(scheme.onSurfaceVariant.copy(alpha = 0.35f)),
                )
                MyBicoccaWordmark(
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                )
                Box(
                    modifier = Modifier
                        .size(15.dp)
                        .shimmer(shimmerInstance)
                        .clip(CircleShape)
                        .background(scheme.primaryContainer),
                )
            }
        }

        // Day / Week / Month segmented pill
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(18.dp)
                .clip(CircleShape)
                .background(scheme.surfaceContainerHigh)
                .padding(2.dp),
            horizontalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            repeat(3) { index ->
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .clip(CircleShape)
                        .then(if (index != 0) Modifier.shimmer(shimmerInstance) else Modifier)
                        .background(
                            if (index == 0) scheme.primary else scheme.surfaceContainerHighest,
                        ),
                )
            }
        }

        // 7-day weekday strip
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .shimmer(shimmerInstance),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Spacer(Modifier.width(8.dp))
            repeat(7) { day ->
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(16.dp)
                        .clip(CircleShape)
                        .background(
                            if (day == 2) scheme.primary else scheme.surfaceContainerHigh,
                        ),
                )
            }
        }

        // Animated shimmering calendar timeline skeleton matching the Home timetable
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .shimmer(shimmerInstance),
        ) {
            Row(
                modifier = Modifier.fillMaxSize(),
                horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxHeight()
                        .width(6.dp)
                        .padding(vertical = 4.dp),
                ) {
                    val dash = remember { PathEffect.dashPathEffect(floatArrayOf(8f, 8f), 0f) }
                    Canvas(Modifier.fillMaxSize()) {
                        drawLine(
                            color = scheme.outlineVariant.copy(alpha = 0.7f),
                            start = Offset(size.width / 2f, 0f),
                            end = Offset(size.width / 2f, size.height),
                            strokeWidth = 2.dp.toPx(),
                            pathEffect = dash,
                        )
                    }
                }

                Column(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight(),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    SkeletonEventBlock(
                        index = 0,
                        animateEntrance = animateEntrance,
                        height = 56.dp,
                        containerColor = scheme.primaryContainer.copy(alpha = 0.72f),
                        accentColor = scheme.primary,
                        titleFraction = 0.72f,
                        subtitleFraction = 0.45f,
                    )
                    SkeletonEventBlock(
                        index = 1,
                        animateEntrance = animateEntrance,
                        height = 46.dp,
                        containerColor = scheme.secondaryContainer.copy(alpha = 0.75f),
                        accentColor = scheme.secondary,
                        titleFraction = 0.62f,
                        subtitleFraction = 0.38f,
                    )
                    SkeletonEventBlock(
                        index = 2,
                        animateEntrance = animateEntrance,
                        height = 52.dp,
                        containerColor = scheme.tertiaryContainer.copy(alpha = 0.72f),
                        accentColor = scheme.tertiary,
                        titleFraction = 0.80f,
                        subtitleFraction = 0.50f,
                    )
                }
            }

            // Shimmering floating action pill in the bottom-end corner
            Box(
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(bottom = 2.dp)
                    .size(width = 28.dp, height = 16.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .background(scheme.primary),
            )
        }

        // Mini bottom navigation bar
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

@Composable
private fun SkeletonEventBlock(
    index: Int,
    animateEntrance: Boolean,
    height: Dp,
    containerColor: Color,
    accentColor: Color,
    titleFraction: Float,
    subtitleFraction: Float,
) {
    val progress = remember { Animatable(if (animateEntrance) 0f else 1f) }
    LaunchedEffect(animateEntrance) {
        if (animateEntrance) {
            delay(120L + index * 120L)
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
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(height)
            .graphicsLayer {
                alpha = p.coerceIn(0f, 1f)
                val s = lerp(0.90f, 1f, p)
                scaleX = s
                scaleY = s
                translationY = (1f - p) * 18f
            }
            .clip(RoundedCornerShape(12.dp))
            .background(containerColor)
            .padding(horizontal = 8.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        Box(
            modifier = Modifier
                .width(3.dp)
                .fillMaxHeight()
                .clip(CircleShape)
                .background(accentColor),
        )
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            ShimmerBox(
                modifier = Modifier
                    .fillMaxWidth(titleFraction)
                    .height(7.dp),
                shape = CircleShape,
            )
            ShimmerBox(
                modifier = Modifier
                    .fillMaxWidth(subtitleFraction)
                    .height(5.dp),
                shape = CircleShape,
            )
        }
    }
}
