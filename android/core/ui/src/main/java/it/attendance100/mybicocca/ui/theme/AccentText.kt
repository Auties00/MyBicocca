package it.attendance100.mybicocca.ui.theme

import android.util.LruCache
import androidx.compose.material3.ColorScheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import androidx.core.graphics.ColorUtils

/** What WCAG AA asks for text. */
private const val TextContrast = 4.5f

/** What WCAG AA asks for large text (from 24 sp, or 19 sp in bold) and for icons with a meaning. */
private const val MarkContrast = 3f

/**
 * [accent] for text on the page. The accents are made to be filled and written on; some of them, the
 * bright ones of the courses most of all, cannot be read as text themselves. This gives the accent
 * where it can be read and else the nearest tone of the same hue that can: a darker one in light
 * mode, a lighter one in dark mode.
 *
 * The ground is the neutral container that is hardest to read on, so one tone fits everywhere on
 * the page. [tint] is the share of the accent that is washed over it, as in a chip. On the
 * container of an accent use its own role, such as [ColorScheme.onTertiaryContainer].
 */
fun ColorScheme.accentText(accent: Color = primary, tint: Float = 0f): Color =
    accent.readableOn(tintedGround(accent, tint), TextContrast)

/** The same for large text, icons and progress bars, which may stay closer to the accent. */
fun ColorScheme.accentMark(accent: Color = primary, tint: Float = 0f): Color =
    accent.readableOn(tintedGround(accent, tint), MarkContrast)

private fun ColorScheme.tintedGround(accent: Color, tint: Float) =
    accent.copy(alpha = tint).compositeOver(surfaceContainerHighest)

/** This color, or its nearest tone with at least this [contrast] to an opaque [ground]. */
fun Color.readableOn(ground: Color, contrast: Float = TextContrast): Color {
    if (contrastWith(ground) >= contrast) return this
    val key = Triple(this, ground, contrast)
    return tones[key] ?: toneReadableOn(ground, contrast).also { tones.put(key, it) }
}

private val tones = LruCache<Triple<Color, Color, Float>, Color>(128)

private fun Color.toneReadableOn(ground: Color, contrast: Float): Color {
    val (hue, chroma, tone) = FloatArray(3).also { ColorUtils.colorToM3HCT(toArgb(), it) }
    val step = if (Color.Black.contrastWith(ground) > Color.White.contrastWith(ground)) -1f else 1f
    return generateSequence(tone + step) { it + step }
        .map { Color(ColorUtils.M3HCTToColor(hue, chroma, it.coerceIn(0f, 100f))) }
        .first { it.contrastWith(ground) >= contrast }
}

private fun Color.contrastWith(other: Color): Float {
    val (dark, light) = listOf(luminance(), other.luminance()).sorted()
    return (light + 0.05f) / (dark + 0.05f)
}
