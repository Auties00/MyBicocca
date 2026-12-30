package it.attendance100.mybicocca.domain.model.elearning.quiz

/** The attempt has moved on since these answers were given, so the platform took none of them. */
class QuizAttemptOutOfStepException(cause: Throwable) : Exception("The quiz attempt has moved on", cause)
