package it.attendance100.mybicocca.ui.screen.onboarding.component

import android.content.ContentResolver
import android.net.Uri
import android.view.TextureView
import android.view.ViewGroup
import androidx.annotation.RawRes
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.ui.screen.onboarding.OnboardingStep
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

private const val DefaultClipAspectRatio = 480f / 990f
private const val AffluencesClipAspectRatio = 480f / 844f

internal fun OnboardingStep.previewAspectRatio(): Float = when (this) {
    OnboardingStep.Affluences -> AffluencesClipAspectRatio
    else -> DefaultClipAspectRatio
}

@RawRes
internal fun OnboardingStep.previewVideoRes(dark: Boolean): Int? = when (this) {
    OnboardingStep.Welcome -> if (dark) R.raw.onboarding_welcome_dark else R.raw.onboarding_welcome_light
    OnboardingStep.Esse3 -> if (dark) R.raw.onboarding_esse3_dark else R.raw.onboarding_esse3_light
    OnboardingStep.Elearning -> if (dark) R.raw.onboarding_elearning_dark else R.raw.onboarding_elearning_light
    OnboardingStep.Affluences -> if (dark) R.raw.onboarding_affluences_dark else R.raw.onboarding_affluences_light
    OnboardingStep.Mensa -> if (dark) R.raw.onboarding_mensa_dark else R.raw.onboarding_mensa_light
    OnboardingStep.AccountSetup,
    OnboardingStep.AccountProtection,
    OnboardingStep.OptionalServices,
    OnboardingStep.Complete,
    -> null
}

@Composable
internal fun OnboardingFullPhoneVideo(
    @RawRes videoRes: Int,
    aspectRatio: Float = DefaultClipAspectRatio,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val outerShape = RoundedCornerShape(30.dp)
    val innerShape = RoundedCornerShape(25.dp)

    Box(
        modifier = modifier
            .aspectRatio(aspectRatio)
            .shadow(
                elevation = 16.dp,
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
                .background(scheme.surfaceContainerLowest),
        ) {
            LoopingRawVideo(
                videoRes = videoRes,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

@Composable
internal fun OnboardingPeekPhoneVideo(
    @RawRes videoRes: Int,
    aspectRatio: Float = DefaultClipAspectRatio,
    stageHeight: Dp = 276.dp,
    phoneWidth: Dp = 240.dp,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val outerShape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)
    val innerShape = RoundedCornerShape(topStart = 23.dp, topEnd = 23.dp)

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(stageHeight)
            .clipToBounds(),
        contentAlignment = Alignment.TopCenter,
    ) {
        Box(
            modifier = Modifier
                .padding(top = 6.dp)
                .width(phoneWidth)
                .wrapContentHeight(unbounded = true, align = Alignment.Top)
                .aspectRatio(aspectRatio)
                .shadow(
                    elevation = 10.dp,
                    shape = outerShape,
                    ambientColor = scheme.scrim.copy(alpha = 0.12f),
                    spotColor = scheme.scrim.copy(alpha = 0.16f),
                )
                .clip(outerShape)
                .background(scheme.surfaceContainerHighest)
                .border(1.dp, scheme.outlineVariant.copy(alpha = 0.7f), outerShape)
                .padding(start = 5.dp, end = 5.dp, top = 5.dp),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .clip(innerShape)
                    .background(scheme.surfaceContainerLowest),
            ) {
                LoopingRawVideo(
                    videoRes = videoRes,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }

        Box(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .height(64.dp)
                .background(
                    Brush.verticalGradient(
                        colors = listOf(Color.Transparent, scheme.surface),
                    ),
                ),
        )
    }
}

@Composable
private fun LoopingRawVideo(
    @RawRes videoRes: Int,
    modifier: Modifier = Modifier,
) {
    if (LocalInspectionMode.current) {
        Box(modifier = modifier.background(MaterialTheme.colorScheme.surfaceContainerHigh))
        return
    }

    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var firstFrameRendered by remember(videoRes) { mutableStateOf(false) }

    val player = remember(videoRes) {
        ExoPlayer.Builder(context).build().apply {
            val uri = Uri.Builder()
                .scheme(ContentResolver.SCHEME_ANDROID_RESOURCE)
                .authority(context.packageName)
                .path(videoRes.toString())
                .build()
            setMediaItem(MediaItem.fromUri(uri))
            repeatMode = Player.REPEAT_MODE_ALL
            volume = 0f
            playWhenReady = true
            prepare()
        }
    }

    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onRenderedFirstFrame() {
                firstFrameRendered = true
            }
        }
        player.addListener(listener)
        onDispose {
            player.removeListener(listener)
            player.release()
        }
    }

    DisposableEffect(lifecycleOwner, player) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> player.play()
                Lifecycle.Event.ON_PAUSE -> player.pause()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    val videoAlpha by animateFloatAsState(
        targetValue = if (firstFrameRendered) 1f else 0f,
        animationSpec = tween(durationMillis = 240),
        label = "video_reveal",
    )

    // TextureView respects Compose clipping, rounded corners, and AnimatedContent transitions.
    AndroidView(
        factory = { viewContext ->
            TextureView(viewContext).apply {
                layoutParams = ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                )
            }
        },
        update = { textureView ->
            player.setVideoTextureView(textureView)
        },
        onRelease = { textureView ->
            player.clearVideoTextureView(textureView)
        },
        modifier = modifier.alpha(videoAlpha),
    )
}

@Composable
internal fun OnboardingExpandedVideoPane(
    step: OnboardingStep,
    modifier: Modifier = Modifier,
) {
    val dark = LocalDarkTheme.current
    val videoRes = step.previewVideoRes(dark) ?: return
    val scheme = MaterialTheme.colorScheme

    Box(
        modifier = modifier
            .clip(RoundedCornerShape(32.dp))
            .background(scheme.surfaceContainerLow)
            .padding(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        OnboardingFullPhoneVideo(
            videoRes = videoRes,
            aspectRatio = step.previewAspectRatio(),
            modifier = Modifier.fillMaxHeight(0.92f),
        )
    }
}
