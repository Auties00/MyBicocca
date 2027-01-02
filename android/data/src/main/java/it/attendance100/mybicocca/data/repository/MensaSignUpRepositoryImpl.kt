package it.attendance100.mybicocca.data.repository

import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.data.network.changesOnceEngine
import it.attendance100.mybicocca.data.remote.compass.signup.CompassActivationReply
import it.attendance100.mybicocca.data.remote.compass.signup.CompassEmailCheck
import it.attendance100.mybicocca.data.remote.compass.signup.CompassSignUpClient
import it.attendance100.mybicocca.data.remote.compass.signup.CompassSignUpInput
import it.attendance100.mybicocca.data.remote.compass.signup.CompassSignUpReply
import it.attendance100.mybicocca.data.remote.compass.signup.CompassSignUpUnavailable
import it.attendance100.mybicocca.domain.model.mensa.MensaActivationResult
import it.attendance100.mybicocca.domain.model.mensa.MensaEmailCheck
import it.attendance100.mybicocca.domain.model.mensa.MensaSignUpInput
import it.attendance100.mybicocca.domain.model.mensa.MensaSignUpResult
import it.attendance100.mybicocca.domain.model.mensa.MensaSignUpUnavailableException
import it.attendance100.mybicocca.domain.repository.MensaSignUpRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import javax.inject.Inject

/** [MensaSignUpRepository] over Compass's sign-up pages, through a [CompassSignUpClient] per sign-up. */
class MensaSignUpRepositoryImpl @Inject constructor() : MensaSignUpRepository {

    private var client: CompassSignUpClient? = null

    override suspend fun start() = call {
        client?.close()
        client = CompassSignUpClient(changesOnceEngine()).also { it.start() }
    }

    override suspend fun captcha(): ByteArray = call { requireClient().captcha() }

    override suspend fun checkEmail(email: String): MensaEmailCheck = call {
        when (val check = requireClient().checkEmail(email)) {
            null -> MensaEmailCheck.Unknown
            CompassEmailCheck.Usable -> MensaEmailCheck.Usable
            is CompassEmailCheck.Refused -> MensaEmailCheck.Refused(check.message)
        }
    }

    /**
     * Timed as the canteen sign-up journey: the form is the step that can fail, while the
     * activation code arrives by mail at the user's pace. A refusal (a field Compass rejected)
     * is a rejected outcome, not an error.
     */
    override suspend fun submit(input: MensaSignUpInput): MensaSignUpResult = call {
        val span = Telemetry.start(Journey.MENSA_SIGNUP)
        try {
            val reply = requireClient().submit(
                CompassSignUpInput(
                    firstName = input.firstName.trim(),
                    lastName = input.lastName.trim(),
                    email = input.email.trim(),
                    password = input.password,
                    passwordConfirm = input.passwordConfirm,
                    captcha = input.captcha.trim(),
                ),
            )
            when (reply) {
                is CompassSignUpReply.NeedsActivation -> MensaSignUpResult.NeedsCode(reply.email.ifBlank { input.email.trim() })
                is CompassSignUpReply.Refused -> MensaSignUpResult.Refused(reply.reasons)
            }.also { span.stop(if (it is MensaSignUpResult.Refused) Outcome.REJECTED else Outcome.OK) }
        } catch (cause: Throwable) {
            span.fail(cause)
            throw cause
        }
    }

    override suspend fun activate(email: String, code: String): MensaActivationResult = call {
        // The code is not tied to the session, so a sign-up resumed later needs no new one.
        val activator = client ?: CompassSignUpClient(changesOnceEngine()).also { client = it }
        when (val reply = activator.activate(email.trim(), code.trim())) {
            CompassActivationReply.Activated -> MensaActivationResult.Activated
            is CompassActivationReply.Failed -> MensaActivationResult.Failed(reply.message)
        }
    }

    override fun close() {
        client?.close()
        client = null
    }

    private fun requireClient(): CompassSignUpClient =
        client ?: throw IllegalStateException("start() first")

    private suspend fun <T> call(block: suspend () -> T): T = withContext(Dispatchers.IO) {
        try {
            block()
        } catch (e: CompassSignUpUnavailable) {
            throw MensaSignUpUnavailableException(e.message.orEmpty(), e)
        }
    }
}
