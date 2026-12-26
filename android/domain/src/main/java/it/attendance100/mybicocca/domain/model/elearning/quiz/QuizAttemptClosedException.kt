package it.attendance100.mybicocca.domain.model.elearning.quiz

/** The attempt is over on the e-learning platform: submitted elsewhere, or closed when time ran out. */
class QuizAttemptClosedException(cause: Throwable) : Exception("The quiz attempt is already closed", cause)
