package it.attendance100.mybicocca.domain.usecase.elearning.quiz

import it.attendance100.mybicocca.domain.repository.ElearningQuizRepository
import java.time.Instant
import javax.inject.Inject

/** The time on the e-learning platform, by which a quiz ends. */
class ElearningTimeUseCase @Inject constructor(
    private val repository: ElearningQuizRepository,
) {
    operator fun invoke(): Instant = repository.elearningTime()
}
