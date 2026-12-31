package it.mybicocca.compat

import android.app.Activity
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.WindowInsets
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.window.OnBackInvokedDispatcher

/**
 * The page in a WebView, as an app that shows the web inside itself does: JavaScript and storage on,
 * links kept in the view, the system's bars and the keyboard kept off the page, back going back in
 * the page's history. Debuggable, so chromedriver reaches it through Appium's web context.
 * `adb shell am start -n it.mybicocca.compat/.WebViewActivity -d <url>`
 */
class WebViewActivity : Activity() {
	private lateinit var web: WebView

	override fun onCreate(state: Bundle?) {
		super.onCreate(state)
		WebView.setWebContentsDebuggingEnabled(true)
		web = WebView(this)
		web.settings.javaScriptEnabled = true
		web.settings.domStorageEnabled = true
		web.webViewClient = WebViewClient()
		web.webChromeClient = WebChromeClient()
		val frame = FrameLayout(this)
		frame.addView(web)
		// Edge to edge from API 35: the bars and the keyboard are kept off the page by padding.
		frame.setOnApplyWindowInsetsListener { view, insets ->
			if (Build.VERSION.SDK_INT >= 30) {
				val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
				view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
			} else {
				@Suppress("DEPRECATION")
				view.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
			}
			// Taken here, and not handed on: the WebView has them for its page's safe area too, which then kept off
			// the bars a second time, an empty strip above the page's own bar (Android 17, CI run 52878852159).
			if (Build.VERSION.SDK_INT >= 30) WindowInsets.CONSUMED
			else {
				@Suppress("DEPRECATION")
				insets.consumeSystemWindowInsets()
			}
		}
		setContentView(frame)
		if (Build.VERSION.SDK_INT >= 33)
			onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { back() }
		// Built again for a change of dark mode, display size or font size: the page and its history
		// come back, as an app that keeps its state brings them back (not the page's memory or its
		// sessionStorage: the page starts afresh at its address).
		if (state == null || web.restoreState(state) == null) load(intent)
	}

	override fun onSaveInstanceState(out: Bundle) {
		super.onSaveInstanceState(out)
		web.saveState(out)
	}

	// The old view goes at once, and with it its DevTools target: one left to be collected stays
	// listed, and the driver could not tell it from the new one.
	override fun onDestroy() {
		(web.parent as? FrameLayout)?.removeView(web)
		web.destroy()
		super.onDestroy()
	}

	override fun onNewIntent(intent: Intent) {
		super.onNewIntent(intent)
		load(intent)
	}

	private fun load(intent: Intent) {
		intent.dataString?.let { web.loadUrl(it) }
	}

	private fun back() {
		if (web.canGoBack()) web.goBack() else finish()
	}

	@Deprecated("Called below API 33 only")
	override fun onBackPressed() {
		back()
	}
}
