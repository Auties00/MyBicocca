package it.attendance100.mybicocca.ui.theme

import android.animation.ValueAnimator
import android.app.Activity
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Choreographer
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.animation.PathInterpolator
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.window.DialogWindowProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume
import kotlin.math.hypot

/** The circular reveal's duration. */
private const val REVEAL_MILLIS = 1200L

/** Minimum gap between two accepted theme changes. */
private const val THROTTLE_MILLIS = 350L

/** A pre-taken capture older than this no longer matches what's on screen. */
private const val MAX_PREPARED_AGE_MILLIS = 250L

/** How long to wait for the new theme to reach composition before revealing anyway. */
private const val THEME_APPLY_TIMEOUT_MILLIS = 500L

/**
 * Drives the "splash" theme-change transition. The old look of the app window (and of an open
 * sheet window) is captured with [PixelCopy] and laid over that same window as a plain view, so
 * there is no extra window: system bars, insets and z-order stay untouched. The new theme is
 * applied underneath only once the frozen old frame is on screen; a circle then grows from the
 * tapped control, cutting the old look away to uncover the new one.
 *
 * Where the transition can't run (API < 26, or a capture fails) [reveal] just applies the change.
 */
@Stable
class ThemeRevealController internal constructor(
    private val activityWindow: Window,
    private val scope: CoroutineScope,
) {
    private var job: Job? = null
    private var appliedVersion = 0
    private var appliedWaiter: (() -> Unit)? = null

    internal fun notifyThemeComposed() {
        appliedVersion++
        appliedWaiter?.invoke()
    }

    private var lastAcceptedAt = SystemClock.uptimeMillis() - THROTTLE_MILLIS

    /** True while changes are being ignored by the throttle; read it to drop press feedback. */
    var throttled by mutableStateOf(false)
        private set

    /**
     * Whether the throttle is ignoring changes right now. Unlike [throttled] this is computed from the
     * clock, so it is exact at the instant of a tap even while the UI hasn't recomposed yet.
     */
    fun isThrottledNow(): Boolean = SystemClock.uptimeMillis() - lastAcceptedAt < THROTTLE_MILLIS

    /**
     * Throttle for theme changes: returns true (and starts a new window) when at least
     * [THROTTLE_MILLIS] have passed since the last accepted change, false when the change must be
     * ignored. Call it once per user-initiated change, before [reveal] or a direct apply.
     */
    fun acceptChange(): Boolean {
        val now = SystemClock.uptimeMillis()
        if (now - lastAcceptedAt < THROTTLE_MILLIS) return false
        lastAcceptedAt = now
        throttled = true
        scope.launch {
            delay(THROTTLE_MILLIS)
            if (SystemClock.uptimeMillis() - lastAcceptedAt >= THROTTLE_MILLIS) throttled = false
        }
        return true
    }

    private class Prepared(val sourceView: View, val shots: Deferred<List<Bitmap>?>, val at: Long)

    private var prepared: Prepared? = null

    private fun windowsOf(sourceView: View): List<Window> = buildList {
        add(activityWindow)
        dialogWindowOf(sourceView)?.let(::add)
    }

    /** Captures every window involved, in parallel (one request per window, all in flight at once). */
    private fun captureAsync(sourceView: View): Deferred<List<Bitmap>?> {
        val windows = windowsOf(sourceView)
        return scope.async {
            val shots = coroutineScope { windows.map { w -> async { capture(w) } }.awaitAll() }
            if (shots.any { it == null }) null else shots.filterNotNull()
        }
    }

    /**
     * Starts capturing the current look ahead of time: call it on touch-down of a control that is
     * about to call [reveal]. The click then finds the old frame already taken, so the overlay can
     * go up in the very frame of the click, with no capture wait and no frame that differs from the
     * live one. A capture older than [MAX_PREPARED_AGE_MILLIS] is not trusted (e.g. a long drag).
     */
    fun prepare(sourceView: View) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        prepared?.shots?.cancel()
        prepared = Prepared(sourceView, captureAsync(sourceView), SystemClock.uptimeMillis())
    }

    /**
     * @param sourceView a view in the window the control lives in (the sheet's, when in a sheet).
     * @param origin the splash centre in [sourceView]'s window coordinates.
     * @param apply persists the new theme choice.
     */
    fun reveal(sourceView: View, origin: Offset, apply: () -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            apply()
            return
        }
        val ready = prepared?.takeIf {
            it.sourceView === sourceView && SystemClock.uptimeMillis() - it.at <= MAX_PREPARED_AGE_MILLIS
        }
        if (ready == null) prepared?.shots?.cancel()
        prepared = null
        // Taken now only when [prepare] didn't run (or went stale); otherwise already in flight/done.
        val pendingShots = ready?.shots ?: captureAsync(sourceView)

        job?.cancel()
        job = scope.launch {
            val windows = windowsOf(sourceView)
            val sourceLoc = IntArray(2).also { sourceView.rootView.getLocationOnScreen(it) }
            val screenX = origin.x + sourceLoc[0]
            val screenY = origin.y + sourceLoc[1]

            val overlays = mutableListOf<RevealView>()
            var animator: ValueAnimator? = null
            try {
                val shots = pendingShots.await()
                if (shots == null) { apply(); return@launch }

                windows.forEachIndexed { i, w ->
                    val decor = w.decorView as ViewGroup
                    val loc = IntArray(2).also { decor.getLocationOnScreen(it) }
                    val view = RevealView(decor.context, shots[i], screenX - loc[0], screenY - loc[1])
                    decor.addView(
                        view,
                        ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
                    )
                    overlays += view
                }

                // The old frame is a view in the same tree as the content, so it is drawn in the same
                // traversal as (or before) any recomposed content: the theme change is async (store
                // write, then recomposition), so it can't reach the screen ahead of this view.

                val versionBefore = appliedVersion
                apply()
                withTimeoutOrNull(THEME_APPLY_TIMEOUT_MILLIS) {
                    suspendCancellableCoroutine { cont ->
                        appliedWaiter = { if (appliedVersion != versionBefore && cont.isActive) cont.resume(Unit) }
                        cont.invokeOnCancellation { appliedWaiter = null }
                    }
                }
                appliedWaiter = null
                // The composed theme is drawn in the very next traversal, before the animator's first frame.

                suspendCancellableCoroutine { cont ->
                    val a = ValueAnimator.ofFloat(0f, 1f).apply {
                        duration = REVEAL_MILLIS
                        interpolator = PathInterpolator(0.05f, 0.7f, 0.1f, 1f)
                        addUpdateListener { anim -> overlays.forEach { it.progress = anim.animatedValue as Float } }
                        addListener(object : android.animation.AnimatorListenerAdapter() {
                            override fun onAnimationEnd(animation: android.animation.Animator) {
                                if (cont.isActive) cont.resume(Unit)
                            }
                        })
                    }
                    animator = a
                    cont.invokeOnCancellation { a.cancel() }
                    a.start()
                }
            } finally {
                animator?.removeAllListeners()
                animator?.cancel()
                overlays.forEach { v -> (v.parent as? ViewGroup)?.removeView(v); v.release() }
            }
        }
    }

    private suspend fun awaitFrames(count: Int) = repeat(count) {
        suspendCancellableCoroutine { cont ->
            Choreographer.getInstance().postFrameCallback { if (cont.isActive) cont.resume(Unit) }
        }
    }

    private fun dialogWindowOf(view: View): Window? {
        var parent: Any? = view.parent
        while (parent != null) {
            if (parent is DialogWindowProvider) return parent.window.takeIf { it !== activityWindow }
            parent = (parent as? View)?.parent
        }
        return null
    }

    private suspend fun capture(window: Window): Bitmap? {
        val decor = window.decorView
        if (decor.width <= 0 || decor.height <= 0) return null
        val bitmap = Bitmap.createBitmap(decor.width, decor.height, Bitmap.Config.ARGB_8888)
        val ok = suspendCancellableCoroutine { cont ->
            runCatching {
                PixelCopy.request(
                    window,
                    Rect(0, 0, decor.width, decor.height),
                    bitmap,
                    { result -> if (cont.isActive) cont.resume(result == PixelCopy.SUCCESS) },
                    Handler(Looper.getMainLooper()),
                )
            }.onFailure { if (cont.isActive) cont.resume(false) }
        }
        return if (ok) bitmap else null
    }
}

/** Draws the frozen old frame, minus a circle that grows with [progress]. */
private class RevealView(
    context: Context,
    private var bitmap: Bitmap?,
    private val originX: Float,
    private val originY: Float,
) : View(context) {
    private val clearPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR)
    }
    private val dst = Rect()

    var progress: Float = 0f
        set(value) {
            field = value
            invalidate()
        }

    init {
        isClickable = false
        isFocusable = false
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    override fun onTouchEvent(event: android.view.MotionEvent?) = false

    override fun onDraw(canvas: Canvas) {
        val bmp = bitmap ?: return
        val maxRadius = maxOf(
            hypot(originX, originY),
            hypot(width - originX, originY),
            hypot(originX, height - originY),
            hypot(width - originX, height - originY),
        )
        val save = canvas.saveLayer(0f, 0f, width.toFloat(), height.toFloat(), null)
        dst.set(0, 0, width, height)
        canvas.drawBitmap(bmp, null, dst, null)
        canvas.drawCircle(originX, originY, maxRadius * progress, clearPaint)
        canvas.restoreToCount(save)
    }

    fun release() {
        bitmap = null
    }
}

/** The active [ThemeRevealController]; null outside [ThemeRevealHost] (previews, tests). */
val LocalThemeReveal = staticCompositionLocalOf<ThemeRevealController?> { null }

/**
 * Installs the [ThemeRevealController] for [content]. [themeKey] must change whenever the
 * *resolved* theme (dark flag or palette) does, so the controller knows the new theme has
 * reached composition.
 */
@Composable
fun ThemeRevealHost(
    activity: Activity,
    themeKey: Any,
    content: @Composable () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val controller = remember(activity) { ThemeRevealController(activity.window, scope) }

    LaunchedEffect(themeKey) { controller.notifyThemeComposed() }

    CompositionLocalProvider(LocalThemeReveal provides controller, content = content)
}

/**
 * Starts capturing the current look the moment a finger lands on this element, ahead of the click
 * that will call [ThemeRevealController.reveal] (see [ThemeRevealController.prepare]). Observes on
 * the initial pass and consumes nothing, so the element's own gestures are unaffected.
 */
fun Modifier.prepareThemeReveal(controller: ThemeRevealController?, view: View): Modifier =
    if (controller == null) this else pointerInput(controller, view) {
        awaitEachGesture {
            awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            controller.prepare(view)
        }
    }
