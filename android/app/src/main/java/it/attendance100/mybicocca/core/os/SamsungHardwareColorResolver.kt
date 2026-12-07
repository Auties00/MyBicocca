package it.attendance100.mybicocca.core.os

import android.content.Context
import android.os.Build
import android.util.Log
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** Resolved physical casing finish for the running device. */
@Immutable
data class HardwareFinish(
    val marketingName: String,
    val color: Color,
    val rawSku: String,
)

/**
 * Physical hardware finish resolved during app startup (before the first frame draws), or `null`
 * on non-Samsung devices, unknown SKUs, or Compose Previews.
 */
val LocalHardwareFinish = staticCompositionLocalOf<HardwareFinish?> { null }

/**
 * Silently resolves the physical casing color of Samsung devices from `ril.product_code` (falling
 * back to `ril.product_code2`) against `assets/samsung_colors_android.json`.
 */
object SamsungHardwareColorResolver {

    private const val TAG = "SamsungColorResolver"
    private const val ASSET_PATH = "samsung_colors_android.json"
    private val MODEL_PREFIX_REGEX = Regex("^(SM-[A-Z]\\d{3,4})")

    @Volatile
    private var cachedDefaultResolved = false

    @Volatile
    private var cachedDefaultFinish: HardwareFinish? = null

    /**
     * Resolves the physical finish on [Dispatchers.IO], returning `null` on non-Samsung devices or
     * when no strict model+color match exists (unless [allowFallback] is `true`).
     */
    suspend fun resolve(
        context: Context,
        allowFallback: Boolean = false,
    ): HardwareFinish? {
        if (!Build.MANUFACTURER.equals("samsung", ignoreCase = true)) return null
        if (!allowFallback && cachedDefaultResolved) return cachedDefaultFinish

        val resolved = withContext(Dispatchers.IO) {
            resolveBlocking(context.applicationContext, allowFallback)
        }
        if (!allowFallback) {
            cachedDefaultFinish = resolved
            cachedDefaultResolved = true
        }
        return resolved
    }

    private fun resolveBlocking(context: Context, allowFallback: Boolean): HardwareFinish? {
        val rawSku = readSystemProperty("ril.product_code")
            ?: readSystemProperty("ril.product_code2")
            ?: run {
                Log.d(TAG, "No ril.product_code property available")
                return null
            }

        val parsed = parseSku(rawSku, fallbackModel = Build.MODEL) ?: run {
            Log.d(TAG, "Unrecognized Samsung SKU format: $rawSku")
            return null
        }

        val jsonText = runCatching {
            context.assets.open(ASSET_PATH).bufferedReader().use { it.readText() }
        }.getOrNull() ?: return null

        val match = lookupFinish(
            jsonText = jsonText,
            modelPrefix = parsed.first,
            colorCode = parsed.second,
            rawSku = rawSku.trim().uppercase(),
            allowFallback = allowFallback,
        )
        if (match != null) {
            Log.i(
                TAG,
                "Resolved Samsung hardware finish: ${match.marketingName} (${match.hexString()}) from SKU=${match.rawSku}",
            )
        } else {
            Log.d(
                TAG,
                "No Samsung hardware finish match for model=${parsed.first}, colorCode=${parsed.second}, sku=$rawSku",
            )
        }
        return match
    }

    private fun readSystemProperty(key: String): String? {
        var process: Process? = null
        return try {
            process = ProcessBuilder("/system/bin/getprop", key)
                .redirectErrorStream(true)
                .start()
            val value = process.inputStream.bufferedReader().use { it.readText() }.trim()
            process.waitFor()
            value.takeIf { it.isNotEmpty() }
        } catch (_: Throwable) {
            null
        } finally {
            process?.destroy()
        }
    }

    /**
     * End-sliced Samsung SKU parser:
     * - Validates `sku` starts with `"SM-"` and has length >= 13.
     * - Extracts `modelPrefix` via `^(SM-[A-Z]\d{3,4})` (falling back to [fallbackModel]).
     * - Extracts the 2-letter `colorCode` immediately preceding `[Storage(1)][CSC(3)]`.
     */
    internal fun parseSku(
        rawSku: String,
        fallbackModel: String = "",
    ): Pair<String, String>? {
        val sku = rawSku.trim().uppercase()
        if (!sku.startsWith("SM-") || sku.length < 13) return null

        val modelPrefix = MODEL_PREFIX_REGEX.find(sku)?.groupValues?.get(1)
            ?: fallbackModel.trim().uppercase().takeIf { it.isNotEmpty() }
            ?: return null

        val colorCode = sku.dropLast(4).takeLast(2)
        if (colorCode.length != 2 || !colorCode.all { it.isLetter() }) return null

        return modelPrefix to colorCode
    }

    internal fun lookupFinish(
        jsonText: String,
        modelPrefix: String,
        colorCode: String,
        rawSku: String,
        allowFallback: Boolean = false,
    ): HardwareFinish? {
        return runCatching {
            val root = JSONObject(jsonText)
            val entry = root.optJSONObject("models")
                ?.optJSONObject(modelPrefix)
                ?.optJSONArray(colorCode)
                ?: if (allowFallback) {
                    root.optJSONObject("fallback")?.optJSONArray(colorCode)
                } else {
                    null
                }
                ?: return null

            if (entry.length() < 2) return null
            val name = entry.optString(0).takeIf { it.isNotBlank() } ?: return null
            val hex = entry.optString(1).takeIf { it.isNotBlank() } ?: return null
            val color = parseHexColor(hex) ?: return null
            HardwareFinish(
                marketingName = name,
                color = color,
                rawSku = rawSku,
            )
        }.getOrNull()
    }

    internal fun parseHexColor(hex: String): Color? {
        val clean = hex.trim().removePrefix("#")
        val value = clean.toLongOrNull(16) ?: return null
        return when (clean.length) {
            6 -> Color(0xFF000000L or value)
            8 -> Color(value)
            else -> null
        }
    }

    private fun HardwareFinish.hexString(): String {
        val r = (color.red * 255f + 0.5f).toInt().coerceIn(0, 255)
        val g = (color.green * 255f + 0.5f).toInt().coerceIn(0, 255)
        val b = (color.blue * 255f + 0.5f).toInt().coerceIn(0, 255)
        return String.format("#%02X%02X%02X", r, g, b)
    }
}
