package it.attendance100.mybicocca.demo.capture

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import dagger.hilt.android.AndroidEntryPoint
import it.attendance100.mybicocca.demo.DemoMensa
import it.attendance100.mybicocca.demo.DemoStudent
import it.attendance100.mybicocca.demo.repository.DemoAdminMessageRepository
import it.attendance100.mybicocca.domain.model.account.ServiceSlot
import it.attendance100.mybicocca.domain.repository.CoffeecAppRepository
import it.attendance100.mybicocca.domain.repository.LibraryRepository
import it.attendance100.mybicocca.domain.repository.MensaRepository
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.repository.CareerInViewRepository
import it.attendance100.mybicocca.core.os.selectAppLanguage
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.domain.model.settings.ThemeMode
import it.attendance100.mybicocca.domain.repository.AppearanceSettingsRepository
import it.attendance100.mybicocca.ui.navigation.ShellCommand
import it.attendance100.mybicocca.ui.navigation.ShellCommands
import kotlinx.coroutines.runBlocking
import javax.inject.Inject

/**
 * Lets the capture script steer the running demo app over adb:
 *
 *     adb shell am broadcast -n <package>/<this class> --es shot Screenshot_Fees
 *     adb shell am broadcast -n <package>/<this class> --es palette Oceano
 *     adb shell am broadcast -n <package>/<this class> --es language en
 *
 * `shot` jumps to a catalogue entry; `palette` picks the colour palette and leaves light or dark
 * to the system, which the script switches itself; `language` pins the app language, taking
 * effect when the app is next started. `--ez stack true` answers with the routes now on the back
 * stack, so the script can tell a shot that landed on the wrong screen.
 *
 *     adb shell am broadcast -n <package>/<this class> --es service coffeecapp --ez loggedIn false
 *
 * signs the demo student out of (or back into) `mensa`, `library` or `coffeecapp`, to check each
 * screen's signed-out state. `--es announcement long` (or `short`) shows an invented announcement.
 */
@AndroidEntryPoint
class DemoCaptureReceiver : BroadcastReceiver() {

    @Inject
    lateinit var appearance: AppearanceSettingsRepository

    @Inject
    lateinit var careerInView: CareerInViewRepository

    @Inject
    lateinit var announcements: DemoAdminMessageRepository

    @Inject
    lateinit var mensa: MensaRepository

    @Inject
    lateinit var library: LibraryRepository

    @Inject
    lateinit var coffeecApp: CoffeecAppRepository

    override fun onReceive(context: Context, intent: Intent) {
        intent.getStringExtra(EXTRA_PALETTE)?.let { name ->
            val palette = AppTheme.entries.firstOrNull { it.name.equals(name, ignoreCase = true) }
            if (palette == null) {
                Log.w(TAG, "Unknown palette $name")
            } else {
                runBlocking {
                    appearance.setAppTheme(palette)
                    appearance.setThemeMode(ThemeMode.System)
                }
            }
        }
        intent.getStringExtra(EXTRA_SERVICE)?.let { service ->
            setLoggedIn(service, intent.getBooleanExtra(EXTRA_LOGGED_IN, true))
        }
        intent.getStringExtra(EXTRA_ANNOUNCEMENT)?.let { size ->
            announcements.showSample(long = size == "long")
        }
        intent.getStringExtra(EXTRA_LANGUAGE)?.let { tag ->
            selectAppLanguage(context, tag)
        }
        if (intent.hasExtra(EXTRA_STACK)) {
            resultData = ShellCommands.stack.joinToString(",") { it::class.java.name.removePrefix(ScreenshotCatalog.ROUTE_PACKAGE).replace('$', '.') }
        }
        intent.getStringExtra(EXTRA_SHOT)?.let { name ->
            val catalog = ScreenshotCatalog.parse(context.assets.open(ScreenshotCatalog.ASSET).reader().use { it.readText() })
            val shot = catalog.shot(name)
            if (shot == null) {
                Log.w(TAG, "Unknown shot $name")
            } else {
                careerInView.choose(DemoStudent.accountId, shot.career?.let(::CareerId) ?: DemoStudent.careerId)
                ShellCommands.send(ShellCommand(shot.tab, shot.routes, shot.buildingsList, shot.building))
            }
        }
    }

    private fun setLoggedIn(service: String, loggedIn: Boolean) = runBlocking {
        when (service.lowercase()) {
            "mensa" -> if (loggedIn) mensa.login(DemoMensa.session.email, "demo", ServiceSlot.Active) else mensa.logout()
            "library" -> if (loggedIn) {
                library.confirmEmailValidation(DemoStudent.USERNAME, "demo-request", ServiceSlot.Active)
            } else {
                library.logout()
            }
            "coffeecapp" -> if (loggedIn) coffeecApp.login(DEMO_PHONE, "demo", ServiceSlot.Active) else coffeecApp.logout()
            else -> Log.w(TAG, "Unknown service $service")
        }
    }

    private companion object {
        const val TAG = "DemoCapture"
        const val EXTRA_SHOT = "shot"
        const val EXTRA_PALETTE = "palette"
        const val EXTRA_LANGUAGE = "language"
        const val EXTRA_ANNOUNCEMENT = "announcement"
        const val EXTRA_STACK = "stack"
        const val EXTRA_SERVICE = "service"
        const val EXTRA_LOGGED_IN = "loggedIn"
        const val DEMO_PHONE = "+39 333 000 0000"
    }
}
