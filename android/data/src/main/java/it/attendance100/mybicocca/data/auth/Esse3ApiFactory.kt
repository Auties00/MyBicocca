package it.attendance100.mybicocca.data.auth

import io.ktor.client.HttpClientConfig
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
 * credentials, saved ones are guarded by their [SavedPassword], HTTP timings are recorded, and the
 * request count Esse3 reports on its answers feeds the credential's [Esse3Budget].
 */
@Singleton
class Esse3ApiFactory(
    private val rateLimits: Esse3RateLimits,
    private val configure: HttpClientConfig<*>.() -> Unit,
) {
    @Inject
    constructor(rateLimits: Esse3RateLimits) : this(rateLimits, {})

    /** @param savedPassword What guards [credentials] when they are saved ones; null for typed ones. */
    fun create(credentials: AccountCredentials, savedPassword: SavedPassword? = null): Esse3Api {
        val budget = rateLimits.budget(credentials.username)
        return build(credentials, budget, savedPassword).also { api ->
            savedPassword?.signIn = { api.auth.login() }
            rateLimits.bind(api, budget)
        }
    }

    private fun build(
        credentials: AccountCredentials,
        budget: Esse3Budget,
        savedPassword: SavedPassword?,
    ): Esse3Api = Esse3Api {
        // Outside the timeout: waiting for a turn is no slow answer.
        if (savedPassword != null) install(SavedPasswordGuard) { password = savedPassword }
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
        install(HttpMetrics) { service = Service.ESSE3 }
        observeRateLimit(budget)
        sendChangesOnce(
            isSignIn = { it.url.encodedPath.endsWith("/login") },
            onSignInSent = { savedPassword?.signInLeaves() },
        )
        configure()
    }

    private companion object {
        const val TIMEOUT_MS = 30_000L
    }
}
