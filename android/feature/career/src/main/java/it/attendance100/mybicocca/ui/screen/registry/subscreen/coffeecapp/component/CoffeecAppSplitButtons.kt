package it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.component

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Keyboard
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material.icons.outlined.SwapHoriz
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.lerp
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.ui.screen.onboarding.component.ActionBarHeight
import it.attendance100.mybicocca.ui.screen.onboarding.component.ActionConnectedRadius
import it.attendance100.mybicocca.ui.screen.onboarding.component.ActionPillRadius
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme

/** One half of a [CoffeecAppSplitButtons]. Null colours fall back to the muted tonal surface. */
internal data class CoffeecAppSplitAction(
    val label: String,
    val onClick: () -> Unit,
    val icon: ImageVector? = null,
    val enabled: Boolean = true,
    val container: Color? = null,
    val content: Color? = null,
    val testTag: String? = null,
)

/**
 * Two actions joined into one pill, like the onboarding's: the outer corners round, the inner ones
 * tight. When [showEnd] turns false the end action folds away and the start one takes the whole
 * row, its inner corners rounding back into a pill.
 */
@Composable
internal fun CoffeecAppSplitButtons(
    start: CoffeecAppSplitAction,
    end: CoffeecAppSplitAction,
    modifier: Modifier = Modifier,
    showEnd: Boolean = true,
) {
    val presence by animateFloatAsState(
        targetValue = if (showEnd) 1f else 0f,
        animationSpec = MaterialTheme.motionScheme.defaultSpatialSpec(),
        label = "split-presence",
    )
    val inner = lerp(ActionPillRadius, ActionConnectedRadius, presence)
    Row(modifier = modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        SplitHalf(
            action = start,
            shape = RoundedCornerShape(
                topStart = ActionPillRadius,
                bottomStart = ActionPillRadius,
                topEnd = inner,
                bottomEnd = inner,
            ),
            modifier = Modifier.weight(1f),
        )
        if (presence > 0.001f) {
            Spacer(Modifier.width(4.dp * presence))
            SplitHalf(
                action = end,
                shape = RoundedCornerShape(
                    topStart = inner,
                    bottomStart = inner,
                    topEnd = ActionPillRadius,
                    bottomEnd = ActionPillRadius,
                ),
                modifier = Modifier
                    .weight(presence)
                    .graphicsLayer { alpha = presence },
            )
        }
    }
}

@Composable
private fun SplitHalf(action: CoffeecAppSplitAction, shape: RoundedCornerShape, modifier: Modifier) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    FilledTonalButton(
        onClick = { haptic.tap(); action.onClick() },
        enabled = action.enabled,
        shape = shape,
        colors = ButtonDefaults.filledTonalButtonColors(
            containerColor = action.container ?: scheme.surfaceContainerHighest,
            contentColor = action.content ?: scheme.onSurface,
        ),
        contentPadding = PaddingValues(horizontal = 12.dp),
        modifier = modifier
            .height(ActionBarHeight)
            .then(if (action.testTag != null) Modifier.testTag(action.testTag) else Modifier),
    ) {
        action.icon?.let {
            Icon(it, contentDescription = null, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(
            text = action.label,
            style = MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
            softWrap = false,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** The accent half of a pair, as the onboarding colours it: a deep container in dark mode. */
@Composable
internal fun coffeecAppBrandColors(): Pair<Color, Color> {
    val scheme = MaterialTheme.colorScheme
    return if (LocalDarkTheme.current) {
        scheme.primaryContainer to scheme.onPrimaryContainer
    } else {
        scheme.primary to scheme.onPrimary
    }
}

/** A touch on a piece of artwork: a feather and a slight give, springing back on release. */
internal fun Modifier.coffeecAppPressFeedback(): Modifier = composed {
    val haptic = rememberHapticManager()
    var pressed by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(
        targetValue = if (pressed) PRESSED_ART_SCALE else 1f,
        animationSpec = spring(stiffness = Spring.StiffnessHigh),
        label = "art-press",
    )
    this
        .pointerInput(Unit) {
            detectTapGestures(
                onPress = {
                    pressed = true
                    haptic.feather()
                    tryAwaitRelease()
                    pressed = false
                },
            )
        }
        .graphicsLayer {
            scaleX = scale
            scaleY = scale
        }
}

private const val PRESSED_ART_SCALE = 0.96f

@Preview(name = "CoffeecApp split buttons", widthDp = COFFEECAPP_PREVIEW_WIDTH)
@Composable
private fun CoffeecAppSplitButtonsPreview() {
    CoffeecAppPreviewHost {
        val scheme = MaterialTheme.colorScheme
        val (brand, onBrand) = coffeecAppBrandColors()
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            CoffeecAppSplitButtons(
                start = CoffeecAppSplitAction("Scan QR", {}, Icons.Outlined.QrCodeScanner),
                end = CoffeecAppSplitAction("Type the code", {}, Icons.Outlined.Keyboard),
            )
            CoffeecAppSplitButtons(
                start = CoffeecAppSplitAction("Scan QR", {}, Icons.Outlined.QrCodeScanner),
                end = CoffeecAppSplitAction("Type the code", {}, Icons.Outlined.Keyboard),
                showEnd = false,
            )
            CoffeecAppSplitButtons(
                start = CoffeecAppSplitAction("Remove", {}, Icons.Outlined.Delete, content = scheme.error),
                end = CoffeecAppSplitAction("Change tag", {}, Icons.Outlined.SwapHoriz, container = brand, content = onBrand),
            )
        }
    }
}
