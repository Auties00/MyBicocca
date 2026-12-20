package it.attendance100.mybicocca.ui.component.code

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Matrix
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asComposePath
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.graphics.shapes.Morph
import androidx.graphics.shapes.toPath
import it.attendance100.mybicocca.core.os.rememberHapticManager
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * [rows]×[columns] (2×5 by default) readonly OTP-style code display modeled on Mensa's activation `CodeBoxes`,
 * without a separate copy button.
 *
 * Touching anywhere on the boxes (or incrementing [externalCopyTrigger] from a search deep-link)
 * copies [rawCodeToCopy] to the system clipboard, triggers a crisp haptic tap, sweeps a staggered
 * domino highlight across all the boxes, and pops a morphing `Circle -> Sunny` checkmark badge in
 * above the code for ~1 second before popping it back out.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun ReadOnlyCodeBoxes(
    code: String,
    clipboardLabel: String,
    modifier: Modifier = Modifier,
    rawCodeToCopy: String = code,
    compact: Boolean = false,
    columns: Int = 5,
    rows: Int = 2,
    externalCopyTrigger: Int = 0,
    onCopied: (() -> Unit)? = null,
) {
    val context = LocalContext.current
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()

    val chars = remember(code) {
        code.filter { it.isLetterOrDigit() }.take(columns * rows).padEnd(columns * rows, ' ')
    }
    val codeRows = remember(chars, columns) { chars.chunked(columns) }

    val boxFlashes = remember(columns) { List(columns * rows) { Animatable(0f) } }
    val checkScale = remember { Animatable(0f) }
    val checkAlpha = remember { Animatable(0f) }
    val checkMorphProgress = remember { Animatable(0f) }
    val pressScale = remember { Animatable(1f) }
    val sunnyMorph = remember { Morph(MaterialShapes.Circle, MaterialShapes.Sunny) }

    var internalCopyCount by remember { mutableIntStateOf(0) }

    suspend fun playFeedbackAndCopy() {
        copyPlainText(context, clipboardLabel, rawCodeToCopy)
        haptic.tap()
        onCopied?.invoke()

        coroutineScope {
            // Tactile press bounce on the grid
            launch {
                pressScale.animateTo(0.965f, tween(80))
                pressScale.animateTo(
                    1f,
                    spring(
                        dampingRatio = Spring.DampingRatioMediumBouncy,
                        stiffness = Spring.StiffnessMedium,
                    ),
                )
            }

            // Staggered domino flash across all the boxes
            boxFlashes.forEachIndexed { idx, anim ->
                launch {
                    delay(idx * 24L)
                    anim.snapTo(1f)
                    anim.animateTo(0f, tween(520, easing = FastOutSlowInEasing))
                }
            }

            // Checkmark badge pop-in -> 1s hold -> pop-out
            launch {
                checkAlpha.snapTo(1f)
                checkScale.snapTo(0.2f)
                checkMorphProgress.snapTo(0f)
                coroutineScope {
                    launch {
                        checkScale.animateTo(
                            targetValue = 1f,
                            animationSpec = spring(
                                dampingRatio = Spring.DampingRatioMediumBouncy,
                                stiffness = Spring.StiffnessMediumLow,
                            ),
                        )
                    }
                    launch {
                        checkMorphProgress.animateTo(
                            targetValue = 1f,
                            animationSpec = spring(
                                dampingRatio = Spring.DampingRatioLowBouncy,
                                stiffness = Spring.StiffnessLow,
                            ),
                        )
                    }
                }
                delay(1_050L)
                coroutineScope {
                    launch {
                        checkScale.animateTo(0f, tween(210, easing = FastOutSlowInEasing))
                    }
                    launch {
                        checkAlpha.animateTo(0f, tween(190, easing = FastOutSlowInEasing))
                    }
                }
            }
        }
    }

    LaunchedEffect(externalCopyTrigger) {
        if (externalCopyTrigger > 0) {
            playFeedbackAndCopy()
        }
    }

    // A long code on one row leaves each box barely wider than its letter.
    val dense = columns > 10
    val boxShape = RoundedCornerShape(if (dense) 6.dp else if (compact) 11.dp else 14.dp)
    val boxMinHeight: Dp = if (dense) 34.dp else if (compact) 40.dp else 48.dp
    val gap: Dp = if (dense) 3.dp else if (compact) 6.dp else 8.dp
    val textStyle = if (dense) {
        MaterialTheme.typography.labelLarge.copy(letterSpacing = 0.sp)
    } else if (compact) {
        MaterialTheme.typography.titleMedium
    } else {
        MaterialTheme.typography.titleLarge
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .graphicsLayer {
                scaleX = pressScale.value
                scaleY = pressScale.value
            }
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                role = Role.Button,
                onClick = {
                    internalCopyCount++
                    scope.launch { playFeedbackAndCopy() }
                },
            ),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(gap),
        ) {
            codeRows.forEachIndexed { rowIndex, rowChars ->
                val offset = rowIndex * columns
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(gap),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    repeat(columns) { col ->
                        val flash = boxFlashes[offset + col].value
                        val containerColor = lerp(
                            scheme.surfaceContainerHigh,
                            scheme.primaryContainer,
                            flash * 0.85f,
                        )
                        val borderColor = lerp(
                            scheme.outlineVariant,
                            scheme.primary,
                            flash,
                        )
                        val borderWidth = if (flash > 0.25f) 1.8.dp else 1.dp
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .defaultMinSize(minHeight = boxMinHeight)
                                .clip(boxShape)
                                .background(containerColor)
                                .border(borderWidth, borderColor, boxShape)
                                .padding(vertical = if (compact) 6.dp else 9.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = rowChars.getOrNull(col)?.toString()?.trim().orEmpty(),
                                style = textStyle,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold,
                                color = lerp(scheme.onSurface, scheme.onPrimaryContainer, flash * 0.7f),
                            )
                        }
                    }
                }
            }
        }

        // Pop-in / Pop-out Sunny Checkmark overlay centered above the 2x5 grid
        if (checkAlpha.value > 0.01f) {
            val badgeShape = remember(checkMorphProgress.value) {
                SunnyMorphShape(sunnyMorph, checkMorphProgress.value)
            }
            Box(
                modifier = Modifier
                    .graphicsLayer {
                        alpha = checkAlpha.value
                        scaleX = checkScale.value
                        scaleY = checkScale.value
                        translationY = -(1f - checkScale.value) * 10.dp.toPx()
                    }
                    .shadow(elevation = 6.dp, shape = badgeShape, clip = false)
                    .size(if (compact) 46.dp else 54.dp)
                    .clip(badgeShape)
                    .background(scheme.primary),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.Check,
                    contentDescription = null,
                    tint = scheme.onPrimary,
                    modifier = Modifier.size(if (compact) 24.dp else 28.dp),
                )
            }
        }
    }
}

private fun copyPlainText(context: Context, label: String, text: String) {
    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    clipboard.setPrimaryClip(ClipData.newPlainText(label, text))
}

private class SunnyMorphShape(
    private val morph: Morph,
    private val progress: Float,
) : Shape {
    override fun createOutline(
        size: Size,
        layoutDirection: LayoutDirection,
        density: Density,
    ): Outline {
        val matrix = Matrix()
        matrix.scale(size.width, size.height)
        val path = morph.toPath(progress.coerceIn(0f, 1f)).asComposePath()
        path.transform(matrix)
        return Outline.Generic(path)
    }
}
