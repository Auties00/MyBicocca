package it.attendance100.mybicocca.core.os

import android.app.Activity
import android.content.pm.ActivityInfo
import android.graphics.Point
import android.os.Build
import android.util.DisplayMetrics

/** Short side, in dp, from which a screen has room for landscape: tablets and unfolded foldables. */
private const val LANDSCAPE_MIN_SHORT_SIDE_DP = 600

fun screenAllowsLandscape(widthPx: Int, heightPx: Int, densityDpi: Int): Boolean =
    minOf(widthPx, heightPx) * DisplayMetrics.DENSITY_DEFAULT / densityDpi >= LANDSCAPE_MIN_SHORT_SIDE_DP

/**
 * The orientation the app rests in on the current screen: portrait on a phone, where landscape is too
 * short for its pages, free everywhere else. A foldable counts as a phone only while folded.
 */
fun Activity.restingOrientation(): Int {
    // The whole screen, not the window: a tablet in split screen is still a tablet.
    val (width, height) = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        windowManager.maximumWindowMetrics.bounds.let { it.width() to it.height() }
    } else {
        @Suppress("DEPRECATION")
        Point().also { windowManager.defaultDisplay.getRealSize(it) }.let { it.x to it.y }
    }
    // The screen's own density, so that a larger display size setting doesn't turn it into a phone.
    return if (screenAllowsLandscape(width, height, DisplayMetrics.DENSITY_DEVICE_STABLE)) {
        ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    } else {
        ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
    }
}

/** Applies [restingOrientation], unless a full-screen video is holding the screen in landscape. */
fun Activity.applyRestingOrientation() {
    if (requestedOrientation == ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE) return
    requestedOrientation = restingOrientation()
}
