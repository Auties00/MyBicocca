package it.attendance100.mybicocca.data.local.elearning.quiz

import androidx.room.Dao
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

/**
 * Room access to the quiz tables — quizzes, attempts, best grades and local draft answers;
 * every query is account-scoped.
 */
@Dao
interface QuizDao {

    @Query(
        "SELECT * FROM elearning_quizzes " +
            "WHERE account_id = :accountId AND course_id = :courseId " +
            "ORDER BY time_open_ms IS NULL, time_open_ms, name"
    )
    fun observeForCourse(accountId: String, courseId: Int): Flow<List<QuizEntity>>

    @Query("SELECT * FROM elearning_quizzes WHERE account_id = :accountId AND quiz_id = :quizId")
    fun observe(accountId: String, quizId: Int): Flow<QuizEntity?>

    /** Account-wide stream feeding the unified search index. */
    @Query("SELECT * FROM elearning_quizzes WHERE account_id = :accountId")
    fun observeForAccount(accountId: String): Flow<List<QuizEntity>>

    @Query(
        "SELECT * FROM elearning_quiz_attempts " +
            "WHERE account_id = :accountId AND quiz_id = :quizId " +
            "ORDER BY attempt_number DESC"
    )
    fun observeAttempts(accountId: String, quizId: Int): Flow<List<QuizAttemptEntity>>

    @Query("SELECT * FROM elearning_quiz_best_grade WHERE account_id = :accountId AND quiz_id = :quizId")
    fun observeBestGrade(accountId: String, quizId: Int): Flow<QuizBestGradeEntity?>

    @Query(
        "SELECT * FROM elearning_quiz_attempt_answers " +
            "WHERE account_id = :accountId AND attempt_id = :attemptId " +
            "ORDER BY slot"
    )
    fun observeAnswers(accountId: String, attemptId: Int): Flow<List<QuizAttemptAnswerEntity>>

    @Query("SELECT * FROM elearning_quiz_attempt_answers WHERE account_id = :accountId ORDER BY attempt_id, slot")
    fun observeAllAnswers(accountId: String): Flow<List<QuizAttemptAnswerEntity>>

    /** The quiz of an attempt, also after its row has gone, as long as answers for it are here. */
    @Query(
        "SELECT quiz_id FROM elearning_quiz_attempts WHERE account_id = :accountId AND attempt_id = :attemptId " +
            "UNION ALL SELECT quiz_id FROM elearning_quiz_attempt_answers " +
            "WHERE account_id = :accountId AND attempt_id = :attemptId AND quiz_id IS NOT NULL LIMIT 1"
    )
    suspend fun quizOf(accountId: String, attemptId: Int): Int?

    /** Fills in the quiz of answers that were kept before it was on this device. */
    @Query(
        "UPDATE elearning_quiz_attempt_answers SET quiz_id = :quizId, quiz_name = " +
            "COALESCE((SELECT name FROM elearning_quizzes WHERE account_id = :accountId AND quiz_id = :quizId), quiz_name) " +
            "WHERE account_id = :accountId AND (quiz_id = :quizId OR attempt_id IN " +
            "(SELECT attempt_id FROM elearning_quiz_attempts WHERE account_id = :accountId AND quiz_id = :quizId))"
    )
    suspend fun nameAnswers(accountId: String, quizId: Int)

    /** Keeps the end of an attempt beside its answers; an unknown grace period leaves the one before. */
    @Query(
        "UPDATE elearning_quiz_attempt_answers SET ends_at_ms = :endsAtMs, grace_s = COALESCE(:graceS, grace_s) " +
            "WHERE account_id = :accountId AND attempt_id = :attemptId"
    )
    suspend fun noteEnd(accountId: String, attemptId: Int, endsAtMs: Long?, graceS: Long?)

    @Query(
        "UPDATE elearning_quiz_attempt_answers SET waiting_told = 1 " +
            "WHERE account_id = :accountId AND attempt_id = :attemptId"
    )
    suspend fun markWaitingTold(accountId: String, attemptId: Int)

    @Query(
        "UPDATE elearning_quiz_attempt_answers SET left_out = :leftOut " +
            "WHERE account_id = :accountId AND attempt_id = :attemptId AND slot IN (:slots) AND left_out != 'Told'"
    )
    suspend fun markLeftOut(accountId: String, attemptId: Int, slots: List<Int>, leftOut: String)

    @Upsert
    suspend fun upsertQuizzes(rows: List<QuizEntity>)

    @Upsert
    suspend fun upsertAttempts(rows: List<QuizAttemptEntity>)

    @Upsert
    suspend fun upsertBestGrade(row: QuizBestGradeEntity)

    @Upsert
    suspend fun upsertAnswers(rows: List<QuizAttemptAnswerEntity>)

    @Query("DELETE FROM elearning_quizzes WHERE account_id = :accountId AND course_id = :courseId")
    suspend fun deleteQuizzesForCourse(accountId: String, courseId: Int)

    @Query("DELETE FROM elearning_quiz_attempts WHERE account_id = :accountId AND quiz_id = :quizId")
    suspend fun deleteAttemptsForQuiz(accountId: String, quizId: Int)

    @Query("DELETE FROM elearning_quiz_attempt_answers WHERE account_id = :accountId AND attempt_id = :attemptId")
    suspend fun deleteAnswers(accountId: String, attemptId: Int)

    @Query(
        "DELETE FROM elearning_quiz_attempt_answers " +
            "WHERE account_id = :accountId AND attempt_id = :attemptId AND slot NOT IN (:slots)"
    )
    suspend fun deleteAnswersExcept(accountId: String, attemptId: Int, slots: List<Int>)

    @Query(
        "DELETE FROM elearning_quiz_attempt_answers " +
            "WHERE account_id = :accountId AND attempt_id = :attemptId AND slot = :slot AND fields_json = :fieldsJson"
    )
    suspend fun deleteAnswer(accountId: String, attemptId: Int, slot: Int, fieldsJson: String)

    /** Drops [sent], but not an answer that has taken the place of one of them since. */
    @Transaction
    suspend fun deleteSent(sent: List<QuizAttemptAnswerEntity>) =
        sent.forEach { deleteAnswer(it.accountId, it.attemptId, it.slot, it.fieldsJson) }

    /** Makes [rows] the answers of an attempt, beside those of [alsoKept], which are left out. */
    @Transaction
    suspend fun replaceAnswers(
        accountId: String,
        attemptId: Int,
        rows: List<QuizAttemptAnswerEntity>,
        alsoKept: List<Int>,
        leftOut: String,
    ) {
        deleteAnswersExcept(accountId, attemptId, rows.map { it.slot } + alsoKept)
        if (alsoKept.isNotEmpty()) markLeftOut(accountId, attemptId, alsoKept, leftOut)
        if (rows.isNotEmpty()) upsertAnswers(rows)
    }

    @Transaction
    suspend fun replaceForCourse(accountId: String, courseId: Int, rows: List<QuizEntity>) {
        deleteQuizzesForCourse(accountId, courseId)
        if (rows.isNotEmpty()) upsertQuizzes(rows)
    }

    @Transaction
    suspend fun replaceAttempts(accountId: String, quizId: Int, rows: List<QuizAttemptEntity>) {
        deleteAttemptsForQuiz(accountId, quizId)
        if (rows.isNotEmpty()) upsertAttempts(rows)
    }

    @Query("DELETE FROM elearning_quizzes WHERE account_id = :accountId")
    suspend fun deleteAllQuizzes(accountId: String)

    @Query("DELETE FROM elearning_quiz_attempts WHERE account_id = :accountId")
    suspend fun deleteAllAttempts(accountId: String)

    @Query("DELETE FROM elearning_quiz_best_grade WHERE account_id = :accountId")
    suspend fun deleteAllBestGrades(accountId: String)

    @Query("DELETE FROM elearning_quiz_attempt_answers WHERE account_id = :accountId")
    suspend fun deleteAllAnswers(accountId: String)

    @Transaction
    suspend fun clearAllForAccount(accountId: String) {
        deleteAllQuizzes(accountId)
        deleteAllAttempts(accountId)
        deleteAllBestGrades(accountId)
        deleteAllAnswers(accountId)
    }
}
