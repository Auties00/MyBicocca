package it.mybicocca.compat

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Opens the address in a Custom Tab of the browser named by the `host` extra, as an app does with
 * androidx.browser's CustomTabsIntent (without the library: the session extra, set to null, is what
 * makes a view intent a Custom Tab).
 * `adb shell am start -n it.mybicocca.compat/.CustomTabsActivity -d <url> --es host com.android.chrome`
 */
class CustomTabsActivity : Activity() {
	override fun onCreate(state: Bundle?) {
		super.onCreate(state)
		open(intent)
	}

	override fun onNewIntent(intent: Intent) {
		super.onNewIntent(intent)
		open(intent)
	}

	private fun open(intent: Intent) {
		val url = intent.data ?: return
		val tab = Intent(Intent.ACTION_VIEW, url)
		tab.putExtras(Bundle().apply { putBinder("android.support.customtabs.extra.SESSION", null) })
		intent.getStringExtra("host")?.let { tab.setPackage(it) }
		startActivity(tab)
	}
}
