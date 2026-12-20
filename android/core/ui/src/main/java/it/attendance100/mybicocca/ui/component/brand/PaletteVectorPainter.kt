package it.attendance100.mybicocca.ui.component.brand

import android.content.res.Resources
import android.content.res.XmlResourceParser
import androidx.annotation.DrawableRes
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathNode
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.vectorResource
import androidx.compose.ui.unit.dp
import androidx.core.graphics.ColorUtils
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.ui.theme.LocalAppTheme
import org.xmlpull.v1.XmlPullParser

/**
 * Like `painterResource` for a vector drawable, but its brand reds take the current palette's hue,
 * so the app's illustrations follow Oceano, Bosco or Material You. Only saturated reds move:
 * neutrals and other hues (the dispenser's blue water, the fob's steel ring) stay as drawn, and
 * each colour keeps its lightness and transparency, so the shading survives. The MyBicocca palette
 * draws the file untouched.
 *
 * It reads the drawable's XML itself (paths, groups, clip paths, solid and gradient fills), which
 * covers the app's illustrations; anything it cannot read falls back to the unchanged drawable.
 */
@Composable
fun rememberPaletteVectorPainter(@DrawableRes id: Int, resources: Resources = LocalResources.current): Painter {
    val palette = LocalAppTheme.current
    if (palette == AppTheme.Default) return untouched(id, resources)
    val target = MaterialTheme.colorScheme.primary
    val image = remember(id, resources, target) {
        runCatching { PaletteVectorReader(resources, target).read(id) }.getOrNull()
    }
    return if (image != null) rememberVectorPainter(image) else untouched(id, resources)
}

/** The drawable as drawn, from [resources] when they are not the composition's own. */
@Composable
private fun untouched(@DrawableRes id: Int, resources: Resources): Painter =
    if (resources === LocalResources.current) {
        painterResource(id)
    } else {
        rememberVectorPainter(ImageVector.vectorResource(theme = null, res = resources, resId = id))
    }

private const val ANDROID = "http://schemas.android.com/apk/res/android"

/** Saturation of the brand red (#D1224B) the illustrations are drawn in. */
private const val BRAND_SATURATION = 0.726f

private class PaletteVectorReader(private val resources: Resources, target: Color) {
    private val targetHue: Float
    private val saturationScale: Float

    init {
        val hsl = FloatArray(3)
        ColorUtils.colorToHSL(target.toArgb(), hsl)
        targetHue = hsl[0]
        saturationScale = (hsl[1] / BRAND_SATURATION).coerceIn(0.4f, 1.3f)
    }

    /** A group waits for its clip path, which XML lists as its first child. */
    private class PendingGroup(val parser: XmlResourceParser) {
        val name = parser.getAttributeValue(ANDROID, "name").orEmpty()
        val rotation = parser.getAttributeFloatValue(ANDROID, "rotation", 0f)
        val pivotX = parser.getAttributeFloatValue(ANDROID, "pivotX", 0f)
        val pivotY = parser.getAttributeFloatValue(ANDROID, "pivotY", 0f)
        val scaleX = parser.getAttributeFloatValue(ANDROID, "scaleX", 1f)
        val scaleY = parser.getAttributeFloatValue(ANDROID, "scaleY", 1f)
        val translateX = parser.getAttributeFloatValue(ANDROID, "translateX", 0f)
        val translateY = parser.getAttributeFloatValue(ANDROID, "translateY", 0f)
        var clip: List<PathNode> = emptyList()
        var opened = false
    }

    fun read(id: Int): ImageVector {
        val parser = resources.getXml(id)
        try {
            while (parser.next() != XmlPullParser.START_TAG) Unit
            require(parser.name == "vector")
            val builder = ImageVector.Builder(
                defaultWidth = parser.dimension("width").dp,
                defaultHeight = parser.dimension("height").dp,
                viewportWidth = parser.getAttributeFloatValue(ANDROID, "viewportWidth", 0f),
                viewportHeight = parser.getAttributeFloatValue(ANDROID, "viewportHeight", 0f),
            )
            val groups = ArrayDeque<PendingGroup>()
            fun openPending() = groups.forEach { group ->
                if (!group.opened) {
                    builder.addGroup(
                        name = group.name,
                        rotate = group.rotation,
                        pivotX = group.pivotX,
                        pivotY = group.pivotY,
                        scaleX = group.scaleX,
                        scaleY = group.scaleY,
                        translationX = group.translateX,
                        translationY = group.translateY,
                        clipPathData = group.clip,
                    )
                    group.opened = true
                }
            }
            while (true) {
                when (parser.next()) {
                    XmlPullParser.END_DOCUMENT -> break
                    XmlPullParser.START_TAG -> when (parser.name) {
                        "group" -> {
                            openPending()
                            groups.addLast(PendingGroup(parser))
                        }
                        "clip-path" -> groups.lastOrNull()?.takeIf { !it.opened }?.clip =
                            addPathNodes(parser.getAttributeValue(ANDROID, "pathData").orEmpty())
                        "path" -> {
                            openPending()
                            addPath(builder, parser)
                        }
                    }
                    XmlPullParser.END_TAG -> if (parser.name == "group") {
                        openPending()
                        groups.removeLast()
                        builder.clearGroup()
                    }
                }
            }
            return builder.build()
        } finally {
            parser.close()
        }
    }

    private fun addPath(builder: ImageVector.Builder, parser: XmlResourceParser) {
        val depth = parser.depth
        val pathData = addPathNodes(parser.getAttributeValue(ANDROID, "pathData").orEmpty())
        val fillType = if (parser.enumAttribute("fillType", "nonZero", "evenOdd") == 1) PathFillType.EvenOdd else PathFillType.NonZero
        val fillAlpha = parser.getAttributeFloatValue(ANDROID, "fillAlpha", 1f)
        val strokeAlpha = parser.getAttributeFloatValue(ANDROID, "strokeAlpha", 1f)
        val strokeWidth = parser.getAttributeFloatValue(ANDROID, "strokeWidth", 0f)
        val strokeMiter = parser.getAttributeFloatValue(ANDROID, "strokeMiterLimit", 4f)
        val cap = when (parser.enumAttribute("strokeLineCap", "butt", "round", "square")) {
            1 -> StrokeCap.Round
            2 -> StrokeCap.Square
            else -> StrokeCap.Butt
        }
        val join = when (parser.enumAttribute("strokeLineJoin", "miter", "round", "bevel")) {
            1 -> StrokeJoin.Round
            2 -> StrokeJoin.Bevel
            else -> StrokeJoin.Miter
        }
        val fill = parser.colorSource("fillColor")
        val stroke = parser.colorSource("strokeColor")

        // An inline aapt gradient is still a child here when the XML is read uncompiled (previews).
        val inline = mutableMapOf<String, Brush?>()
        var inlineAttribute: String? = null
        while (true) {
            val event = parser.next()
            if (event == XmlPullParser.END_DOCUMENT || (event == XmlPullParser.END_TAG && parser.depth == depth)) break
            if (event == XmlPullParser.START_TAG) when (parser.name) {
                "attr" -> inlineAttribute = parser.getAttributeValue(null, "name")?.substringAfter(':')
                "gradient" -> inlineAttribute?.let { inline[it] = readGradient(parser) }
            }
        }

        builder.addPath(
            pathData = pathData,
            pathFillType = fillType,
            fill = inline["fillColor"] ?: fill?.resolve(),
            fillAlpha = fillAlpha,
            stroke = inline["strokeColor"] ?: stroke?.resolve(),
            strokeAlpha = strokeAlpha,
            strokeLineWidth = strokeWidth,
            strokeLineCap = cap,
            strokeLineJoin = join,
            strokeLineMiter = strokeMiter,
        )
    }

    /** A path's colour as written: a literal, or a reference to the resource aapt made of an inline gradient. */
    private inner class ColorSource(val reference: Int, val literal: String?) {
        fun resolve(): Brush? = reference.takeIf { it != 0 }?.let(::gradient)
            ?: literal?.takeIf { it.startsWith("#") }?.let { SolidColor(remap(parseColor(it))) }
    }

    // Layoutlib reports a reference even for a literal colour, so both are kept.
    private fun XmlResourceParser.colorSource(attribute: String): ColorSource? {
        val reference = getAttributeResourceValue(ANDROID, attribute, 0)
        val literal = getAttributeValue(ANDROID, attribute)
        return if (reference == 0 && literal == null) null else ColorSource(reference, literal)
    }

    private fun gradient(id: Int): Brush? {
        val parser: XmlResourceParser = resources.getXml(id) ?: return null
        try {
            while (parser.next() != XmlPullParser.START_TAG) Unit
            return if (parser.name == "gradient") readGradient(parser) else null
        } finally {
            parser.close()
        }
    }

    /** Reads the `<gradient>` the parser stands on, up to its end tag. */
    private fun readGradient(parser: XmlResourceParser): Brush? {
        val depth = parser.depth
        val type = parser.enumAttribute("type", "linear", "radial", "sweep")
        val start = Offset(parser.getAttributeFloatValue(ANDROID, "startX", 0f), parser.getAttributeFloatValue(ANDROID, "startY", 0f))
        val end = Offset(parser.getAttributeFloatValue(ANDROID, "endX", 0f), parser.getAttributeFloatValue(ANDROID, "endY", 0f))
        val center = Offset(parser.getAttributeFloatValue(ANDROID, "centerX", 0f), parser.getAttributeFloatValue(ANDROID, "centerY", 0f))
        val radius = parser.getAttributeFloatValue(ANDROID, "gradientRadius", 0f)
        val ends = listOfNotNull(
            parser.getAttributeValue(ANDROID, "startColor")?.let { 0f to it },
            parser.getAttributeValue(ANDROID, "centerColor")?.let { 0.5f to it },
            parser.getAttributeValue(ANDROID, "endColor")?.let { 1f to it },
        )
        val items = mutableListOf<Pair<Float, String>>()
        while (true) {
            val event = parser.next()
            if (event == XmlPullParser.END_DOCUMENT || (event == XmlPullParser.END_TAG && parser.depth == depth)) break
            if (event == XmlPullParser.START_TAG && parser.name == "item") {
                items += parser.getAttributeFloatValue(ANDROID, "offset", 0f) to parser.getAttributeValue(ANDROID, "color").orEmpty()
            }
        }
        val stops = items.ifEmpty { ends }.map { (offset, color) -> offset to remap(parseColor(color)) }.toTypedArray()
        if (stops.size < 2) return stops.firstOrNull()?.let { SolidColor(it.second) }
        return when (type) {
            1 -> Brush.radialGradient(*stops, center = center, radius = radius.coerceAtLeast(0.01f))
            2 -> Brush.sweepGradient(*stops, center = center)
            else -> Brush.linearGradient(*stops, start = start, end = end)
        }
    }

    /** An enum attribute's index: compiled XML stores the number, uncompiled XML the name. */
    private fun XmlResourceParser.enumAttribute(attribute: String, vararg names: String): Int {
        val raw = getAttributeValue(ANDROID, attribute) ?: return 0
        return raw.toIntOrNull() ?: names.indexOfFirst { it.equals(raw, ignoreCase = true) }.coerceAtLeast(0)
    }

    /** Saturated reds take the palette's hue; everything else stays as drawn. */
    private fun remap(color: Color): Color {
        val hsl = FloatArray(3)
        ColorUtils.colorToHSL(color.toArgb(), hsl)
        val red = hsl[0] >= 320f || hsl[0] <= 25f
        if (!red || hsl[1] < 0.22f) return color
        val moved = ColorUtils.HSLToColor(floatArrayOf(targetHue, (hsl[1] * saturationScale).coerceIn(0f, 1f), hsl[2]))
        return Color(moved).copy(alpha = color.alpha)
    }

    /** Also takes the short #RGB and #ARGB forms, which only compiled XML has already expanded. */
    private fun parseColor(raw: String): Color {
        val hex = raw.removePrefix("#")
        val full = if (hex.length <= 4) hex.map { "$it$it" }.joinToString("") else hex
        return Color(android.graphics.Color.parseColor("#$full"))
    }

    private fun XmlResourceParser.dimension(attribute: String): Float =
        getAttributeValue(ANDROID, attribute)?.takeWhile { it.isDigit() || it == '.' }?.toFloatOrNull() ?: 0f
}
