package it.attendance100.mybicocca.domain.model.elearning.quiz

/**
 * The student's answer data for one question slot of a quiz attempt, expressed as the raw form
 * fields Moodle's question engine processes (e.g. "q123:1_answer" -> "Paris"). Field names are
 * the literal input names from the question HTML, including the hidden ones that must
 * accompany every save; the repository serializes the map against the e-learning client's
 * attempt-data item format.
 *
 * @property slot 1-based question position the fields belong to.
 * @property fields Map of input field name to submitted value.
 * @property known What the platform may have for the question from this device: the answer it had
 *   when this one was given, and those sent since without an answer. Anything else it has comes
 *   from elsewhere. Null when that isn't known.
 * @property text The answer in words, to show it once the question can't be loaded any more; null
 *   when an older version of the app kept it.
 * @property number The number the platform shows for the question.
 */
data class AttemptAnswer(
    val slot: Int,
    val fields: Map<String, String>,
    val known: List<Map<String, String>>? = null,
    val text: String? = null,
    val number: String? = null,
    val leftOut: LeftOut = LeftOut.No,
)

/** Whether an answer stays on this device because the platform has a newer one from elsewhere. */
enum class LeftOut { No, Untold, Told }
