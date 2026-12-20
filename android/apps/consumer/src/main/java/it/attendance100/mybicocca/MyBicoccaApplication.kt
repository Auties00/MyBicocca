package it.attendance100.mybicocca

import android.app.Application
import android.content.Context
import android.os.Build
import androidx.hilt.work.HiltWorkerFactory
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.work.Configuration
import dagger.hilt.android.HiltAndroidApp
import it.attendance100.mybicocca.core.crash.GlobalExceptionHandler
import it.attendance100.mybicocca.core.os.applyAppLanguage
import it.attendance100.mybicocca.core.os.currentProcessName
import it.attendance100.mybicocca.core.os.followsSystemLanguage
import it.attendance100.mybicocca.core.os.systemAppLanguage
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.core.version.AppBuildInfo
import it.attendance100.mybicocca.data.notification.AppForegroundState
import it.attendance100.mybicocca.data.notification.NotificationChannelRegistrar
import it.attendance100.mybicocca.data.notification.UniversityNotificationRefreshScheduler
import it.attendance100.mybicocca.data.observability.CrashReportingController
import it.attendance100.mybicocca.data.observability.TelemetryController
import it.attendance100.mybicocca.data.observability.UnknownValueReporting
import org.lsposed.hiddenapibypass.HiddenApiBypass
import java.time.Clock
import javax.inject.Inject

@HiltAndroidApp
class MyBicoccaApplication : Application(), Configuration.Provider {

    @Inject
    lateinit var workerFactory: HiltWorkerFactory

    @Inject
    lateinit var crashReportingController: CrashReportingController

    @Inject
    lateinit var telemetryController: TelemetryController

    @Inject
    lateinit var unknownValueReporting: UnknownValueReporting

    @Inject
    lateinit var notificationChannelRegistrar: NotificationChannelRegistrar

    @Inject
    lateinit var universityNotificationRefreshScheduler: UniversityNotificationRefreshScheduler

    @Inject
    lateinit var appForegroundState: AppForegroundState

    @Inject
    lateinit var clock: Clock

    init {
        AppBuildInfo.initialize(
            isDebug = BuildConfig.DEBUG,
            buildType = BuildConfig.BUILD_TYPE,
            applicationId = BuildConfig.APPLICATION_ID,
            versionName = BuildConfig.VERSION_NAME,
            versionCode = BuildConfig.VERSION_CODE,
            nightlyIdentifier = BuildConfig.NIGHTLY_IDENTIFIER,
            commitSha = BuildConfig.COMMIT_SHA,
            telemetryUrl = BuildConfig.TELEMETRY_URL,
        )
    }

    override fun attachBaseContext(base: Context) {
        super.attachBaseContext(base)
        // The same-device ADB TLS stack and the OEM NFC extension are hidden APIs; exempt them
        // early, before any component or library can touch them. Hidden API enforcement starts on
        // Android 9, and the bypass library itself needs API 26 classes.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            runCatching { HiddenApiBypass.addHiddenApiExemptions("L") }
        }
    }

    override val workManagerConfiguration: Configuration
        get() = Configuration.Builder()
            .setWorkerFactory(workerFactory)
            .build()

    override fun onCreate() {
        super.onCreate()

        AppClock.clock = clock

        // The :crash process exists only to host CrashActivity: skip the main-process boot
        // work, and crucially never install GlobalExceptionHandler there — a crash inside the
        // crash screen must just die instead of relaunching itself.
        if (currentProcessName()?.endsWith(":crash") == true) return

        crashReportingController.start()
        // Right after crash reporting, so the app-start journey begins as early as it can and
        // breadcrumbs reach the crash reports of everything that follows.
        telemetryController.start()
        ProcessLifecycleOwner.get().lifecycle.addObserver(telemetryController)
        unknownValueReporting.start()
        GlobalExceptionHandler.initialize(this, CrashActivity::class.java)

        // Channels must exist before anything posts to them, and creating one the user has
        // already customized leaves their settings alone, so the earliest point is the right one.
        notificationChannelRegistrar.register()
        universityNotificationRefreshScheduler.start()

        // Started here rather than from the activity: the run that most needs to know the app is
        // *not* on screen is the one that never creates an activity at all.
        appForegroundState.start()

        if (followsSystemLanguage(this)) applyAppLanguage(this, systemAppLanguage(this))
    }
}
