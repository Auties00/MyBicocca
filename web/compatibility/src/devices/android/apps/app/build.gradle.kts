plugins {
	id("com.android.application")
}

android {
	namespace = "it.mybicocca.compat"
	compileSdk = 36
	defaultConfig {
		applicationId = "it.mybicocca.compat"
		// Custom Tabs run on every level the matrix has; the pinned WebView needs API 32 itself.
		minSdk = 24
		targetSdk = 36
		versionCode = 1
		versionName = "1"
	}
}
