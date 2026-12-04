package it.attendance100.mybicocca.domain.usecase.attendance

import it.attendance100.mybicocca.core.observability.Journey
import it.attendance100.mybicocca.core.observability.Outcome
import it.attendance100.mybicocca.core.observability.Telemetry
import it.attendance100.mybicocca.domain.model.attendance.PresenceMarkOutcome
import it.attendance100.mybicocca.domain.model.attendance.PresenceScan
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.repository.AttendanceRepository
import javax.inject.Inject

/**
 * Registers the student's presence from a classified scan on the "Presenze" sub-screen:
 * session links self-mark the Moodle mod_attendance session, lesson codes certify through
 * EasyStaff EasyBadge. Writes the presence on the corresponding backend and reports the
 * outcome to render.
 */
class MarkPresenceUseCase @Inject constructor(
    private val repository: AttendanceRepository,
) {
    suspend operator fun invoke(scan: PresenceScan, careerId: CareerId): PresenceMarkOutcome {
        // Timed by hand: most refusals come back as an outcome, not as an exception.
        val span = Telemetry.start(Journey.PRESENCE_MARK)
        return try {
            repository.registerPresence(scan, careerId).also { span.stop(it.telemetryOutcome) }
        } catch (cause: Throwable) {
            span.fail(cause)
            throw cause
        }
    }
}

/** What a marking attempt amounts to for telemetry: recorded, refused by the session, or failed. */
private val PresenceMarkOutcome.telemetryOutcome: Outcome
    get() = when (this) {
        is PresenceMarkOutcome.Recorded, is PresenceMarkOutcome.AlreadyRecorded -> Outcome.OK
        is PresenceMarkOutcome.WrongCredential,
        is PresenceMarkOutcome.NotOpen,
        is PresenceMarkOutcome.NetworkRestricted,
        is PresenceMarkOutcome.DeviceAlreadyUsed -> Outcome.REJECTED
        is PresenceMarkOutcome.Failed -> Outcome.UNKNOWN
    }
