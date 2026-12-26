// The suite's in-app test app: one APK with a WebView activity and a Custom Tabs launcher. Built on
// the runner with the Android SDK there and the Gradle wrapper (9.3.1, pinned by hash, as the
// repository's app); no plugin beyond the Android Gradle Plugin (9.1.1, as the app), whose built-in
// Kotlin compiles the two activities.
pluginManagement {
	repositories {
		google()
		mavenCentral()
	}
}
dependencyResolutionManagement {
	repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
	repositories {
		google()
		mavenCentral()
	}
}
rootProject.name = "mybicocca-compat"
include(":app")
