package it.attendance100.mybicocca.domain.model.elearning.quiz

/** The attempt's time is up and it only waits to be submitted: the e-learning platform doesn't open it any more. */
class QuizAttemptOverdueException(cause: Throwable) : Exception("The quiz attempt only waits to be submitted", cause)
