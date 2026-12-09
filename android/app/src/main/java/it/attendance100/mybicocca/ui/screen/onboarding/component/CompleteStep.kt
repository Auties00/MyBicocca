package it.attendance100.mybicocca.ui.screen.onboarding.component

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Login
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.ui.component.brand.MyBicoccaWordmark
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingTestTags

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CompleteStepPage(
    applySystemBarPadding: Boolean,
    onEnterApp: () -> Unit,
    modifier: Modifier = Modifier,
    chromeAlphaProvider: () -> Float = { 1f },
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
                        text = stringResource(R.string.onboarding_complete_title),
                        style = MaterialTheme.typography.headlineSmallEmphasized,
                        fontWeight = FontWeight.Bold,
                        color = scheme.onSurface,
                        textAlign = textAlign,
                    )
                    Spacer(Modifier.height(10.dp))
                    Text(
                        text = stringResource(R.string.onboarding_complete_feedback_note),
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

@OnboardingScreenPreviews
@Composable
private fun CompleteStepPagePreview() {
    OnboardingPreviewTheme {
        CompleteStepPage(
            applySystemBarPadding = false,
            onEnterApp = {},
        )
    }
}
