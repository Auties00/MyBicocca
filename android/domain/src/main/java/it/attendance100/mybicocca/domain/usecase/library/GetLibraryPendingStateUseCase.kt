package it.attendance100.mybicocca.domain.usecase.library

import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.library.LibraryBookingDraft
import it.attendance100.mybicocca.domain.model.library.LibraryPendingValidation
import it.attendance100.mybicocca.domain.model.library.LibrarySentBooking
import it.attendance100.mybicocca.domain.model.library.libraryNow
import it.attendance100.mybicocca.domain.repository.LibraryRepository
import java.time.Duration
import java.time.Instant
import java.time.LocalDateTime
import javax.inject.Inject
import it.attendance100.mybicocca.domain.model.account.ServiceSlot

/**
 * Single enforcement point for the validity of the persisted pending validation, booking draft and
 * sent booking. The first two expire after 60 minutes, and a draft whose slot is no longer in the
 * future is invalid; a sent booking matters until its time is over, and one whose confirmation link
 * has expired is unclear, as nobody told whether the link was opened in time.
 * Invalid values are cleared from storage before returning null.
 */
class GetLibraryPendingStateUseCase @Inject constructor(
    private val repository: LibraryRepository,
) {
    suspend fun pendingValidation(slot: ServiceSlot = ServiceSlot.Active): LibraryPendingValidation? {
        val pending = repository.pendingValidation(slot) ?: return null
        val now = Instant.now(AppClock.clock)
        if (!now.isBefore(pending.createdAt.plus(TTL))) {
            repository.clearPendingValidation(slot)
            return null
        }
        return pending
    }

    suspend fun bookingDraft(): LibraryBookingDraft? {
        val draft = repository.bookingDraft() ?: return null
        val now = Instant.now(AppClock.clock)
        val nowLocal = LocalDateTime.now(AppClock.clock)
        val slotStart = LocalDateTime.of(draft.date, draft.startTime)
        if (!now.isBefore(draft.savedAt.plus(TTL)) || !slotStart.isAfter(nowLocal)) {
            repository.clearBookingDraft()
            return null
        }
        return draft
    }

    suspend fun sentBooking(): LibrarySentBooking? {
        val booking = repository.sentBooking() ?: return null
        if (!booking.end.isAfter(libraryNow())) {
            repository.clearSentBooking(booking)
            return null
        }
        val confirmBy = booking.confirmBy
        if (confirmBy != null && !Instant.now(AppClock.clock).isBefore(confirmBy)) {
            return booking.copy(answer = null, confirmBy = null)
        }
        return booking
    }

    private companion object {
        val TTL: Duration = Duration.ofMinutes(60)
    }
}
