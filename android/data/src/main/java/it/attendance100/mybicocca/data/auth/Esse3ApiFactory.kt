package it.attendance100.mybicocca.data.auth

import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.defaultRequest
import io.ktor.client.request.header
import it.attendance100.mybicocca.core.observability.Service
import it.attendance100.mybicocca.data.local.credentials.AccountCredentials
import it.attendance100.mybicocca.data.network.sendChangesOnce
import it.attendance100.mybicocca.data.observability.HttpMetrics
import it.attendance100.mybicocca.data.remote.esse3.api.Esse3Api
import java.util.Base64
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Builds authenticated Esse3 REST clients: every request carries the account's HTTP Basic
 * credentials, the AuthRetry plugin re-establishes the session once on a 401 through the
 * supplied callbacks, HTTP timings are recorded, and the request count Esse3 reports on its
 * answers feeds the credential's [Esse3Budget].
 */
@Singleton
class Esse3ApiFactory @Inject constructor(
    private val rateLimits: Esse3RateLimits,
) {

    fun create(
        credentials: AccountCredentials,
        refresh: suspend () -> Unit,
        onReauthRequired: (Throwable) -> Unit,
    ): Esse3Api {
        val budget = rateLimits.budget(credentials.username)
        return build(credentials, budget, refresh, onReauthRequired).also { rateLimits.bind(it, budget) }
    }

    private fun build(
        credentials: AccountCredentials,
        budget: Esse3Budget,
        refresh: suspend () -> Unit,
        onReauthRequired: (Throwable) -> Unit,
    ): Esse3Api = Esse3Api {
        install(HttpTimeout) {
            connectTimeoutMillis = TIMEOUT_MS
            socketTimeoutMillis = TIMEOUT_MS
            requestTimeoutMillis = TIMEOUT_MS
        }
        defaultRequest {
            val token = "${credentials.username}:${credentials.password}"
                .toByteArray(Charsets.UTF_8)
                .let(Base64.getEncoder()::encodeToString)
            header("Authorization", "Basic $token")
        }
        install(AuthRetry) {
            this.refresh = refresh
            this.onReauthRequired = onReauthRequired
        }
        install(HttpMetrics) { service = Service.ESSE3 }
        observeRateLimit(budget)
        sendChangesOnce()
    }

    private companion object {
        const val TIMEOUT_MS = 30_000L
    }
}
