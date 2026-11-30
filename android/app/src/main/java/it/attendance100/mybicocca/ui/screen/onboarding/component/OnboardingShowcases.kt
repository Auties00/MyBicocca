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
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AlternateEmail
import androidx.compose.material.icons.outlined.EventAvailable
import androidx.compose.material.icons.outlined.Fingerprint
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material.icons.outlined.PlayCircle
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.TakeoutDining
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.R
import kotlinx.coroutines.launch
import java.util.Locale

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun WelcomeHeroShowcase(
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val infinite = rememberInfiniteTransition(label = "welcome_bento")
    val floatA by infinite.animateFloat(
        initialValue = -4f,
        targetValue = 4f,
        animationSpec = infiniteRepeatable(tween(2600, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "floatA",
    )
    val floatB by infinite.animateFloat(
        initialValue = 4f,
        targetValue = -4f,
        animationSpec = infiniteRepeatable(tween(3100, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "floatB",
    )

    OnboardingShowcaseStage(
        accentPrimary = scheme.primaryContainer,
        accentSecondary = scheme.secondaryContainer,
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                WelcomeModuleTile(
                    icon = Icons.Outlined.School,
                    label = stringResource(R.string.onboarding_welcome_pill_career),
                    badgeText = "30L",
                    shape = MaterialShapes.Cookie9Sided.toShape(),
                    container = scheme.primaryContainer,
                    onContainer = scheme.onPrimaryContainer,
                    modifier = Modifier
                        .weight(1f)
                        .offset(y = floatA.dp),
                )
                WelcomeModuleTile(
                    icon = Icons.Outlined.PlayCircle,
                    label = stringResource(R.string.onboarding_welcome_pill_elearning),
                    badgeText = "78%",
                    shape = MaterialShapes.Clover4Leaf.toShape(),
                    container = scheme.secondaryContainer,
                    onContainer = scheme.onSecondaryContainer,
                    modifier = Modifier
                        .weight(1f)
                        .offset(y = floatB.dp),
                )
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                WelcomeModuleTile(
                    icon = Icons.Outlined.LocalLibrary,
                    label = stringResource(R.string.onboarding_welcome_pill_library),
                    badgeText = "LIVE",
                    shape = MaterialShapes.SoftBurst.toShape(),
                    container = scheme.tertiaryContainer,
                    onContainer = scheme.onTertiaryContainer,
                    modifier = Modifier
                        .weight(1f)
                        .offset(y = floatB.dp),
                )
                WelcomeModuleTile(
                    icon = Icons.Outlined.Restaurant,
                    label = stringResource(R.string.onboarding_welcome_pill_mensa),
                    badgeText = "U12",
                    shape = MaterialShapes.Sunny.toShape(),
                    container = scheme.surfaceContainerHighest,
                    onContainer = scheme.onSurface,
                    modifier = Modifier
                        .weight(1f)
                        .offset(y = floatA.dp),
                )
            }
        }
    }
}

@Composable
private fun WelcomeModuleTile(
    icon: ImageVector,
    label: String,
    badgeText: String,
    shape: Shape,
    container: Color,
    onContainer: Color,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(22.dp),
        color = scheme.surface,
        tonalElevation = 2.dp,
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .clip(shape)
                        .background(container),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = icon,
                        contentDescription = null,
                        tint = onContainer,
                        modifier = Modifier.size(20.dp),
                    )
                }
                Surface(
                    shape = CircleShape,
                    color = container.copy(alpha = 0.7f),
                ) {
                    Text(
                        text = badgeText,
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        color = onContainer,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                    )
                }
            }
            Text(
                text = label,
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.SemiBold,
                color = scheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun AccountSetupShowcase(
    emailPreview: String,
    protectionEnabled: Boolean,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val infinite = rememberInfiniteTransition(label = "account_shield")
    val haloScale by infinite.animateFloat(
        initialValue = 0.94f,
        targetValue = 1.08f,
        animationSpec = infiniteRepeatable(tween(1800, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "halo_scale",
    )
    val badgeBg by animateColorAsState(
        targetValue = if (protectionEnabled) scheme.tertiaryContainer else scheme.primaryContainer,
        label = "account_badge_bg",
    )
    val badgeFg by animateColorAsState(
        targetValue = if (protectionEnabled) scheme.onTertiaryContainer else scheme.onPrimaryContainer,
        label = "account_badge_fg",
    )

    val displayEmail = emailPreview.ifBlank { stringResource(R.string.onboarding_account_email_placeholder) }
    val initial = displayEmail.firstOrNull { it.isLetter() }?.uppercaseChar()?.toString() ?: "M"

    OnboardingShowcaseStage(
        accentPrimary = if (protectionEnabled) scheme.tertiaryContainer else scheme.primaryContainer,
        accentSecondary = scheme.secondaryContainer,
        modifier = modifier,
    ) {
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = scheme.surface,
            tonalElevation = 2.dp,
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp),
        ) {
            Column(
                modifier = Modifier.padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        if (protectionEnabled) {
                            Box(
                                modifier = Modifier
                                    .size(58.dp)
                                    .scale(haloScale)
                                    .clip(MaterialShapes.Cookie9Sided.toShape())
                                    .background(scheme.tertiaryContainer.copy(alpha = 0.55f)),
                            )
                        }
                        Box(
                            modifier = Modifier
                                .size(50.dp)
                                .clip(MaterialShapes.Cookie9Sided.toShape())
                                .background(badgeBg),
                            contentAlignment = Alignment.Center,
                        ) {
                            AnimatedContent(
                                targetState = protectionEnabled,
                                transitionSpec = {
                                    (fadeIn(tween(200)) + scaleIn(initialScale = 0.8f)) togetherWith
                                        (fadeOut(tween(150)) + scaleOut(targetScale = 0.8f))
                                },
                                label = "avatar_badge",
                            ) { locked ->
                                if (locked) {
                                    Icon(
                                        imageVector = Icons.Outlined.Fingerprint,
                                        contentDescription = null,
                                        tint = badgeFg,
                                        modifier = Modifier.size(26.dp),
                                    )
                                } else {
                                    Text(
                                        text = initial,
                                        style = MaterialTheme.typography.titleLarge,
                                        fontWeight = FontWeight.Bold,
                                        color = badgeFg,
                                    )
                                }
                            }
                        }
                    }

                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = displayEmail,
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = scheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = if (protectionEnabled) {
                                stringResource(R.string.onboarding_account_showcase_protected)
                            } else {
                                stringResource(R.string.onboarding_account_showcase_local)
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = scheme.onSurfaceVariant,
                        )
                    }
                }

                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    ShowcaseChip(
                        icon = Icons.Outlined.AlternateEmail,
                        text = "@campus.unimib.it",
                        container = scheme.surfaceContainerHigh,
                        content = scheme.onSurface,
                    )
                    ShowcaseChip(
                        icon = if (protectionEnabled) Icons.Outlined.Shield else Icons.Rounded.CheckCircle,
                        text = if (protectionEnabled) {
                            stringResource(R.string.onboarding_account_protection_title)
                        } else {
                            stringResource(R.string.onboarding_account_showcase_no_password)
                        },
                        container = badgeBg,
                        content = badgeFg,
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun Esse3Showcase(
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val gpaAnim = remember { Animatable(24.0f) }
    val cfuAnim = remember { Animatable(0.18f) }

    LaunchedEffect(Unit) {
        launch {
            gpaAnim.animateTo(
                targetValue = 28.6f,
                animationSpec = tween(durationMillis = 1000, easing = FastOutSlowInEasing),
            )
        }
        launch {
            cfuAnim.animateTo(
                targetValue = 132f / 180f,
                animationSpec = tween(durationMillis = 1100, easing = FastOutSlowInEasing),
            )
        }
    }

    val infinite = rememberInfiniteTransition(label = "esse3_float")
    val badgeBob by infinite.animateFloat(
        initialValue = -3f,
        targetValue = 3f,
        animationSpec = infiniteRepeatable(tween(2400, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "grade_bob",
    )
    val badgeSpin by infinite.animateFloat(
        initialValue = -8f,
        targetValue = 8f,
        animationSpec = infiniteRepeatable(tween(3200, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "grade_spin",
    )

    OnboardingShowcaseStage(
        accentPrimary = scheme.primaryContainer,
        accentSecondary = scheme.tertiaryContainer,
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(24.dp),
                color = scheme.surface,
                tonalElevation = 2.dp,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column {
                            Text(
                                text = stringResource(R.string.onboarding_esse3_showcase_avg),
                                style = MaterialTheme.typography.labelMedium,
                                color = scheme.onSurfaceVariant,
                            )
                            Text(
                                text = String.format(Locale.getDefault(), "%.1f", gpaAnim.value),
                                style = MaterialTheme.typography.headlineMedium,
                                fontWeight = FontWeight.Bold,
                                color = scheme.onSurface,
                            )
                        }
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            GradeMedallion(
                                grade = "30L",
                                shape = MaterialShapes.Cookie9Sided.toShape(),
                                container = scheme.primaryContainer,
                                content = scheme.onPrimaryContainer,
                                modifier = Modifier
                                    .offset(y = badgeBob.dp)
                                    .rotate(badgeSpin),
                            )
                            GradeMedallion(
                                grade = "30",
                                shape = MaterialShapes.Clover4Leaf.toShape(),
                                container = scheme.secondaryContainer,
                                content = scheme.onSecondaryContainer,
                                modifier = Modifier.offset(y = (-badgeBob).dp),
                            )
                            GradeMedallion(
                                grade = "28",
                                shape = CircleShape,
                                container = scheme.surfaceContainerHigh,
                                content = scheme.onSurface,
                                modifier = Modifier.offset(y = (badgeBob * 0.6f).dp),
                            )
                        }
                    }

                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                text = stringResource(R.string.onboarding_esse3_showcase_cfu),
                                style = MaterialTheme.typography.labelSmall,
                                color = scheme.onSurfaceVariant,
                            )
                            Text(
                                text = "${(cfuAnim.value * 180).toInt()} / 180 CFU",
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.SemiBold,
                                color = scheme.primary,
                            )
                        }
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(8.dp)
                                .clip(CircleShape)
                                .background(scheme.surfaceContainerHighest),
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(cfuAnim.value)
                                    .fillMaxHeight()
                                    .clip(CircleShape)
                                    .background(scheme.primary),
                            )
                        }
                    }
                }
            }

            ShowcaseChip(
                icon = Icons.Outlined.EventAvailable,
                text = stringResource(R.string.onboarding_esse3_showcase_exam),
                container = scheme.surface,
                content = scheme.onSurface,
                modifier = Modifier.align(Alignment.End),
            )
        }
    }
}

@Composable
private fun GradeMedallion(
    grade: String,
    shape: Shape,
    container: Color,
    content: Color,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .size(40.dp)
            .clip(shape)
            .background(container),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = grade,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.Bold,
            color = content,
        )
    }
}

@Composable
internal fun ElearningShowcase(
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val progressAnim = remember { Animatable(0.15f) }
    LaunchedEffect(Unit) {
        progressAnim.animateTo(
            targetValue = 0.78f,
            animationSpec = tween(durationMillis = 1000, easing = FastOutSlowInEasing),
        )
    }

    val infinite = rememberInfiniteTransition(label = "elearning_eq")
    val bar1 by infinite.animateFloat(
        initialValue = 0.35f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(520, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "eq1",
    )
    val bar2 by infinite.animateFloat(
        initialValue = 0.9f,
        targetValue = 0.3f,
        animationSpec = infiniteRepeatable(tween(680, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "eq2",
    )
    val bar3 by infinite.animateFloat(
        initialValue = 0.4f,
        targetValue = 0.95f,
        animationSpec = infiniteRepeatable(tween(440, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "eq3",
    )

    OnboardingShowcaseStage(
        accentPrimary = scheme.secondaryContainer,
        accentSecondary = scheme.primaryContainer,
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(24.dp),
                color = scheme.surface,
                tonalElevation = 2.dp,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = stringResource(R.string.onboarding_elearning_showcase_course),
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = scheme.onSurface,
                        )
                        Text(
                            text = "${(progressAnim.value * 100).toInt()}%",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                            color = scheme.primary,
                        )
                    }
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(7.dp)
                            .clip(CircleShape)
                            .background(scheme.surfaceContainerHighest),
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(progressAnim.value)
                                .fillMaxHeight()
                                .clip(CircleShape)
                                .background(scheme.primary),
                        )
                    }

                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = scheme.secondaryContainer.copy(alpha = 0.65f),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.PlayCircle,
                                contentDescription = null,
                                tint = scheme.onSecondaryContainer,
                                modifier = Modifier.size(22.dp),
                            )
                            Text(
                                text = stringResource(R.string.onboarding_elearning_showcase_video),
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = FontWeight.Medium,
                                color = scheme.onSecondaryContainer,
                                modifier = Modifier.weight(1f),
                            )
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(3.dp),
                                verticalAlignment = Alignment.Bottom,
                                modifier = Modifier.height(16.dp),
                            ) {
                                listOf(bar1, bar2, bar3).forEach { fraction ->
                                    Box(
                                        modifier = Modifier
                                            .width(3.dp)
                                            .fillMaxHeight(fraction)
                                            .clip(CircleShape)
                                            .background(scheme.onSecondaryContainer),
                                    )
                                }
                            }
                        }
                    }
                }
            }

            ShowcaseChip(
                icon = Icons.Outlined.QrCodeScanner,
                text = stringResource(R.string.onboarding_elearning_showcase_attendance),
                container = scheme.tertiaryContainer,
                content = scheme.onTertiaryContainer,
                modifier = Modifier.align(Alignment.End),
            )
        }
    }
}

@Composable
internal fun AffluencesShowcase(
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val occupancyAnim = remember { Animatable(0.12f) }
    LaunchedEffect(Unit) {
        occupancyAnim.animateTo(
            targetValue = 0.42f,
            animationSpec = tween(durationMillis = 1000, easing = FastOutSlowInEasing),
        )
    }

    val infinite = rememberInfiniteTransition(label = "affluences_live")
    val pulseAlpha by infinite.animateFloat(
        initialValue = 0.35f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(900, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "live_dot",
    )

    OnboardingShowcaseStage(
        accentPrimary = scheme.tertiaryContainer,
        accentSecondary = scheme.secondaryContainer,
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(24.dp),
                color = scheme.surface,
                tonalElevation = 2.dp,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = stringResource(R.string.onboarding_affluences_showcase_library),
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = scheme.onSurface,
                        )
                        Surface(
                            shape = CircleShape,
                            color = scheme.tertiaryContainer,
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(7.dp)
                                        .alpha(pulseAlpha)
                                        .clip(CircleShape)
                                        .background(scheme.tertiary),
                                )
                                Text(
                                    text = stringResource(R.string.onboarding_affluences_showcase_live),
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = scheme.onTertiaryContainer,
                                )
                            }
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "${(occupancyAnim.value * 100).toInt()}%",
                            style = MaterialTheme.typography.headlineSmall,
                            fontWeight = FontWeight.Bold,
                            color = scheme.onSurface,
                        )
                        Text(
                            text = stringResource(R.string.onboarding_affluences_showcase_seats),
                            style = MaterialTheme.typography.labelMedium,
                            color = scheme.onSurfaceVariant,
                        )
                    }

                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(8.dp)
                            .clip(CircleShape)
                            .background(scheme.surfaceContainerHighest),
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(occupancyAnim.value)
                                .fillMaxHeight()
                                .clip(CircleShape)
                                .background(scheme.tertiary),
                        )
                    }
                }
            }

            ShowcaseChip(
                icon = Icons.Outlined.LocalLibrary,
                text = stringResource(R.string.onboarding_affluences_showcase_booking),
                container = scheme.surface,
                content = scheme.onSurface,
                modifier = Modifier.align(Alignment.End),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun MensaShowcase(
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val infinite = rememberInfiniteTransition(label = "mensa_plates")
    val plateBob by infinite.animateFloat(
        initialValue = -3f,
        targetValue = 3f,
        animationSpec = infiniteRepeatable(tween(2300, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "plate_bob",
    )

    OnboardingShowcaseStage(
        accentPrimary = scheme.primaryContainer,
        accentSecondary = scheme.tertiaryContainer,
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(24.dp),
                color = scheme.surface,
                tonalElevation = 2.dp,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = stringResource(R.string.onboarding_mensa_showcase_title),
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = scheme.onSurface,
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy((-8).dp)) {
                            Box(
                                modifier = Modifier
                                    .offset(y = plateBob.dp)
                                    .size(28.dp)
                                    .clip(MaterialShapes.Sunny.toShape())
                                    .background(scheme.primaryContainer),
                            )
                            Box(
                                modifier = Modifier
                                    .offset(y = (-plateBob).dp)
                                    .size(28.dp)
                                    .clip(MaterialShapes.Cookie9Sided.toShape())
                                    .background(scheme.tertiaryContainer),
                            )
                        }
                    }

                    MensaDishRow(
                        label = stringResource(R.string.onboarding_mensa_showcase_dish_1),
                        accent = scheme.primary,
                    )
                    MensaDishRow(
                        label = stringResource(R.string.onboarding_mensa_showcase_dish_2),
                        accent = scheme.tertiary,
                    )
                }
            }

            ShowcaseChip(
                icon = Icons.Outlined.TakeoutDining,
                text = stringResource(R.string.onboarding_mensa_showcase_pickup),
                container = scheme.primaryContainer,
                content = scheme.onPrimaryContainer,
                modifier = Modifier.align(Alignment.End),
            )
        }
    }
}

@Composable
private fun MensaDishRow(
    label: String,
    accent: Color,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(scheme.surfaceContainerLow)
            .padding(horizontal = 12.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            modifier = Modifier
                .size(8.dp)
                .clip(CircleShape)
                .background(accent),
        )
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Medium,
            color = scheme.onSurface,
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CompletionShowcase(
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val pop = remember { Animatable(0.5f) }
    LaunchedEffect(Unit) {
        pop.animateTo(
            targetValue = 1f,
            animationSpec = spring(
                dampingRatio = Spring.DampingRatioMediumBouncy,
                stiffness = Spring.StiffnessLow,
            ),
        )
    }

    val infinite = rememberInfiniteTransition(label = "complete_badge")
    val spin by infinite.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(24_000, easing = LinearEasing), RepeatMode.Restart),
        label = "complete_spin",
    )
    val ringScale by infinite.animateFloat(
        initialValue = 0.92f,
        targetValue = 1.18f,
        animationSpec = infiniteRepeatable(tween(1800, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "complete_ring",
    )

    OnboardingShowcaseStage(
        accentPrimary = scheme.primaryContainer,
        accentSecondary = scheme.tertiaryContainer,
        modifier = modifier,
    ) {
        Box(
            modifier = Modifier
                .padding(vertical = 28.dp)
                .size(144.dp),
            contentAlignment = Alignment.Center,
        ) {
            Box(
                modifier = Modifier
                    .size(136.dp)
                    .scale(ringScale)
                    .clip(MaterialShapes.Cookie9Sided.toShape())
                    .background(scheme.primaryContainer.copy(alpha = 0.45f)),
            )
            Box(
                modifier = Modifier
                    .scale(pop.value)
                    .size(104.dp)
                    .rotate(spin)
                    .clip(MaterialShapes.Cookie9Sided.toShape())
                    .background(scheme.primary),
            )
            Icon(
                imageVector = Icons.Rounded.Check,
                contentDescription = null,
                tint = scheme.onPrimary,
                modifier = Modifier
                    .scale(pop.value)
                    .size(48.dp),
            )
        }
    }
}

@Composable
private fun ShowcaseChip(
    icon: ImageVector,
    text: String,
    container: Color,
    content: Color,
    modifier: Modifier = Modifier,
) {
    Surface(
        shape = CircleShape,
        color = container,
        tonalElevation = 1.dp,
        modifier = modifier,
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = content,
                modifier = Modifier.size(15.dp),
            )
            Text(
                text = text,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.SemiBold,
                color = content,
                fontSize = 12.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
