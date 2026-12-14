package it.attendance100.mybicocca.core.os

import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Coarse form-factor bucket the UI adapts its layouts to.
 *
 * Derived from the window width rather than hardware identity, so the same physical
 * device can land in a different bucket when rotated, resized in multi-window, or unfolded.
 */
enum class DeviceType { Phone, Tablet, Foldable }

/** Buckets a window width into a [DeviceType] using the standard Material 3 width breakpoints (600dp / 840dp). */
fun getDeviceType(windowWidth: Dp): DeviceType = when {
    windowWidth < 600.dp -> DeviceType.Phone
    windowWidth < 840.dp -> DeviceType.Foldable
    else -> DeviceType.Tablet
}

/** Installed at the activity root from the current window width; reading it without a provider throws. */
val LocalDeviceType = staticCompositionLocalOf<DeviceType> {
    error("DeviceType has not been provided. Make sure to wrap your app in a CompositionLocalProvider.")
}