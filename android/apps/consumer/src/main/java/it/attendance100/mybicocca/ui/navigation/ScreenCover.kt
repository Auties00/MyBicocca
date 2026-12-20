package it.attendance100.mybicocca.ui.navigation

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Outline
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.animation.PathInterpolator
import android.widget.ImageView
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/**
 * A still of the screen laid over it, so what is under it can change unseen before [slideAway]
 * takes the still down like a sheet. A bottom sheet is a window of its own, always above the
 * activity's, so [coverWindowOf] carries the still over to it.
 */
internal class ScreenCover private constructor(private val still: Bitmap, activityRoot: ViewGroup) {
    private var view = lay(activityRoot)

    /** Covers the window [content] is in as well, and from then on slides there. */
    fun coverWindowOf(content: View) {
        val root = content.rootView as? ViewGroup ?: return
        val below = view
        view = lay(root)
        // Gone only once the new one is on screen.
        view.postOnAnimation { view.postOnAnimation { remove(below) } }
    }

    suspend fun slideAway() {
        val radius = CORNER_RADIUS_DP * view.resources.displayMetrics.density
        view.outlineProvider = object : ViewOutlineProvider() {
            // Taller than the view by the radius, which leaves the bottom corners square.
            override fun getOutline(view: View, outline: Outline) =
                outline.setRoundRect(0, 0, view.width, view.height + radius.toInt(), radius)
        }
        view.clipToOutline = true
        try {
            suspendCancellableCoroutine { done ->
                view.animate()
                    .translationY(view.height.toFloat())
                    .setDuration(SLIDE_MS)
                    .setInterpolator(PathInterpolator(0.3f, 0f, 0.2f, 1f))
                    .withEndAction { if (done.isActive) done.resume(Unit) }
                // A sheet dismissed meanwhile takes its window, and the animation's end, with it.
                view.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
                    override fun onViewAttachedToWindow(v: View) = Unit
                    override fun onViewDetachedFromWindow(v: View) {
                        if (done.isActive) done.resume(Unit)
                    }
                })
            }
        } finally {
            remove(view)
        }
    }

    fun discard() = remove(view)

    private fun lay(root: ViewGroup) = ImageView(root.context).apply {
        scaleType = ImageView.ScaleType.FIT_XY
        setImageBitmap(still)
        // Keeps touches off what is being revealed.
        isClickable = true
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        root.addView(this, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    private fun remove(view: View) {
        (view.parent as? ViewGroup)?.removeView(view)
    }

    companion object {
        private const val SLIDE_MS = 420L
        private const val CORNER_RADIUS_DP = 28f

        /** Covers [activity] with a still of itself; null when the screen can't be copied. */
        suspend fun over(activity: Activity): ScreenCover? {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null
            val root = activity.window.decorView as? ViewGroup ?: return null
            if (root.width <= 0 || root.height <= 0) return null
            val still = Bitmap.createBitmap(root.width, root.height, Bitmap.Config.ARGB_8888)
            val copied = suspendCancellableCoroutine { copy ->
                runCatching {
                    PixelCopy.request(
                        activity.window,
                        Rect(0, 0, root.width, root.height),
                        still,
                        { result -> if (copy.isActive) copy.resume(result == PixelCopy.SUCCESS) },
                        Handler(Looper.getMainLooper()),
                    )
                }.onFailure { if (copy.isActive) copy.resume(false) }
            }
            return if (copied) ScreenCover(still, root) else null
        }
    }
}
