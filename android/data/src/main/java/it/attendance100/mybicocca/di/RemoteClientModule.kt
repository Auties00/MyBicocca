package it.attendance100.mybicocca.di

import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import io.ktor.client.plugins.HttpTimeout
import it.attendance100.mybicocca.core.observability.Service
import it.attendance100.mybicocca.data.courseselection.PublicEsse3
import it.attendance100.mybicocca.data.easystaff.EasyStaffPlanningPortal
import it.attendance100.mybicocca.data.network.isCoffeecAppRead
import it.attendance100.mybicocca.data.network.isCompassRead
import it.attendance100.mybicocca.data.network.isEasyStaffRead
import it.attendance100.mybicocca.data.network.requireLibraryBookings
import it.attendance100.mybicocca.data.network.sendChangesOnce
import it.attendance100.mybicocca.data.observability.HttpMetrics
import it.attendance100.mybicocca.data.remote.esse3.api.Esse3Api
import it.attendance100.mybicocca.data.remote.affluences.api.AffluencesApi
import it.attendance100.mybicocca.data.remote.coffeecapp.api.CoffeecAppApi
import it.attendance100.mybicocca.data.remote.compass.api.CompassApi
import it.attendance100.mybicocca.data.remote.easystaff.api.EasyStaffApi
import it.attendance100.mybicocca.data.remote.easystaff.api.EasyStaffPlanningApi
import it.attendance100.mybicocca.data.update.GithubReleaseApi
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import javax.inject.Singleton

/**
 * Provides the application-lifetime coroutine scope and the unauthenticated HTTP clients —
 * the APIs that need no signed-in session (EasyStaff and Affluences) — each with HTTP
 * performance metrics installed. Account-bound clients (Esse3, Moodle) are not provided here:
 * they are built per session by the factories in the auth layer.
 */
@Module
@InstallIn(SingletonComponent::class)
object RemoteClientModule {

    @Provides
    @Singleton
    @ApplicationScope
    fun provideAppScope(): CoroutineScope =
        CoroutineScope(SupervisorJob() + Dispatchers.Default)

    @Provides
    @Singleton
    fun provideEasyStaffApi(): EasyStaffApi = EasyStaffApi {
        install(HttpTimeout) {
            connectTimeoutMillis = HTTP_TIMEOUT_MS
            socketTimeoutMillis = EASYSTAFF_TIMEOUT_MS
            requestTimeoutMillis = EASYSTAFF_TIMEOUT_MS
        }
        install(HttpMetrics) { service = Service.EASYSTAFF }
        sendChangesOnce(::isEasyStaffRead)
    }

    /** Esse3 with no credential, for the public offer and logistics of any programme. */
    @Provides
    @Singleton
    fun providePublicEsse3(): PublicEsse3 = PublicEsse3(
        Esse3Api {
            install(HttpTimeout) {
                connectTimeoutMillis = HTTP_TIMEOUT_MS
                socketTimeoutMillis = HTTP_TIMEOUT_MS
                requestTimeoutMillis = HTTP_TIMEOUT_MS
            }
            install(HttpMetrics) { service = Service.ESSE3 }
        },
    )

    /** Portale Planning's information desks, where appointments are booked. */
    @Provides
    @Singleton
    fun provideEasyStaffPlanningApi(): EasyStaffPlanningApi = EasyStaffPlanningApi(EasyStaffPlanningPortal.INFORMATION_DESKS.id, EasyStaffPlanningPortal.INFORMATION_DESKS.code) {
        install(HttpTimeout) {
            connectTimeoutMillis = HTTP_TIMEOUT_MS
            socketTimeoutMillis = HTTP_TIMEOUT_MS
            requestTimeoutMillis = HTTP_TIMEOUT_MS
        }
        install(HttpMetrics) { service = Service.PLANNING }
        sendChangesOnce()
    }

    /** The browser-like User-Agent the Affluences API requires is set inside [AffluencesApi] itself. */
    @Provides
    @Singleton
    fun provideAffluencesApi(): AffluencesApi = AffluencesApi {
        install(HttpMetrics) { service = Service.AFFLUENCES }
        requireLibraryBookings()
        sendChangesOnce()
    }

    /** Fresh & Natural / RistoCloud API client for Bicocca canteens. */
    @Provides
    @Singleton
    fun provideCompassApi(): CompassApi = CompassApi {
        install(HttpMetrics) { service = Service.COMPASS }
        sendChangesOnce(::isCompassRead)
    }

    /** CoffeecApp: OAuth + vending machines, independent of the university backends. */
    @Provides
    @Singleton
    fun provideCoffeecAppApi(): CoffeecAppApi = CoffeecAppApi { sendChangesOnce(::isCoffeecAppRead) }

    /**
     * The GitHub Releases client behind the app-update check. Unauthenticated;
     * the repo coordinates are fixed here, and timeout/headers/metrics live inside [GithubReleaseApi].
     */
    @Suppress("unused")
    @Provides
    @Singleton
    fun provideGithubReleaseApi(): GithubReleaseApi =
        GithubReleaseApi(owner = GITHUB_OWNER, repo = GITHUB_REPO)

    private const val HTTP_TIMEOUT_MS = 30_000L

    /** The catalog of programmes and a programme's subject list for a whole year are large answers. */
    private const val EASYSTAFF_TIMEOUT_MS = 60_000L
    private const val GITHUB_OWNER = "MyBicocca"
    private const val GITHUB_REPO = "MyBicocca"
}
