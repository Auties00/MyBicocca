package it.attendance100.mybicocca.data.local.elearning.quiz

import androidx.room.ColumnInfo
import androidx.room.Entity

/**
 * Locally persisted draft answers for one question slot of a quiz attempt, letting an
 * interrupted attempt resume with its answers intact. Keyed by (account_id, attempt_id, slot);
 * [fieldsJson] is a JSON-encoded map of raw form-field name to submitted value, [knownJson] a list
 * of such maps with what the platform may have for the slot, null when that isn't known.
 *
 * The quiz, the answer in words ([text]) and the question's [number] are kept beside it, to show the
 * answer once neither the attempt nor the question can be loaded any more. [leftOut] says whether it
 * stays here only because the platform has a newer one, and if the student knows. [endsAtMs] and
 * [graceS] say until when the platform takes it, for when the quiz isn't on this device any more, and
 * [waitingTold] whether the student knows that it waits here for a hidden quiz.
 */
@Entity(
    tableName = "elearning_quiz_attempt_answers",
    primaryKeys = ["account_id", "attempt_id", "slot"],
)
data class QuizAttemptAnswerEntity(
    @ColumnInfo(name = "account_id") val accountId: String,
    @ColumnInfo(name = "attempt_id") val attemptId: Int,
    val slot: Int,
    @ColumnInfo(name = "fields_json") val fieldsJson: String,
    @ColumnInfo(name = "known_json") val knownJson: String? = null,
    @ColumnInfo(name = "quiz_id") val quizId: Int? = null,
    @ColumnInfo(name = "quiz_name") val quizName: String? = null,
    val text: String? = null,
    val number: String? = null,
    @ColumnInfo(name = "left_out", defaultValue = "No") val leftOut: String = "No",
    @ColumnInfo(name = "ends_at_ms") val endsAtMs: Long? = null,
    @ColumnInfo(name = "grace_s") val graceS: Long? = null,
    @ColumnInfo(name = "waiting_told", defaultValue = "0") val waitingTold: Boolean = false,
)
