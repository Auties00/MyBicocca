package it.attendance100.mybicocca.admin

import android.app.Application
import dagger.hilt.android.HiltAndroidApp
import it.attendance100.mybicocca.core.version.AppBuildInfo

@HiltAndroidApp
class MyBicoccaAdminApplication : Application() {
    init {
        AppBuildInfo.initialize(
            isDebug = BuildConfig.DEBUG,
            buildType = BuildConfig.BUILD_TYPE,
            applicationId = BuildConfig.APPLICATION_ID,
            versionName = BuildConfig.VERSION_NAME,
            versionCode = BuildConfig.VERSION_CODE,
            nightlyIdentifier = "",
            commitSha = "",
            telemetryUrl = "",
        )
    }
}
