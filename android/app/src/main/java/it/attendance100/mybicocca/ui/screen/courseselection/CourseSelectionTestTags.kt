package it.attendance100.mybicocca.ui.screen.courseselection

/** Stable anchors of the course list, shared by onboarding and the calendar's "Manage courses". */
object CourseSelectionTestTags {
    const val LIST = "courseSelection:list"
    const val LOADING = "courseSelection:loading"
    const val ERROR = "courseSelection:error"
    const val EMPTY = "courseSelection:empty"
    const val SPLIT_PICKER = "courseSelection:splitPicker"
    const val SPLIT_PICKER_DONE = "courseSelection:splitPicker:done"
    const val SAVE = "courseSelection:save"

    fun year(courseYear: Int) = "courseSelection:year:$courseYear"
    fun course(activityCode: String) = "courseSelection:course:$activityCode"
    fun checkbox(activityCode: String) = "courseSelection:checkbox:$activityCode"
    fun split(activityCode: String) = "courseSelection:split:$activityCode"
    fun splitOption(code: String?) = "courseSelection:splitOption:${code ?: "all"}"
}
