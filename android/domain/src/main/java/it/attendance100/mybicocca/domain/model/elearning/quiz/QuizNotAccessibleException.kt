package it.attendance100.mybicocca.domain.model.elearning.quiz

/** The platform shows the student nothing of the quiz any more: it is hidden or gone, or they left the course. */
class QuizNotAccessibleException(cause: Throwable) : Exception("The quiz isn't accessible", cause)
