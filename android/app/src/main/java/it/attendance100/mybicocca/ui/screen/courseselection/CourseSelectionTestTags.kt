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
    const val DETAILS_LOADING = "courseSelection:detailsLoading"
    const val ADD_SHEET = "courseSelection:add"
    const val ADD_SEARCH_FIELD = "courseSelection:add:search"
    const val ADD_HINT = "courseSelection:add:hint"
    const val ADD_LOADING = "courseSelection:add:loading"
    const val ADD_EMPTY = "courseSelection:add:empty"
    const val ADD_ERROR = "courseSelection:add:error"
    const val ADD_RESULTS = "courseSelection:add:results"
    const val ADD_MORE = "courseSelection:add:more"

    fun year(courseYear: Int) = "courseSelection:year:$courseYear"
    fun course(activityCode: String) = "courseSelection:course:$activityCode"
    fun checkbox(activityCode: String) = "courseSelection:checkbox:$activityCode"
    fun split(activityCode: String) = "courseSelection:split:$activityCode"
    fun addCourse(courseYear: Int) = "courseSelection:addCourse:$courseYear"
    fun addResult(activityCode: String) = "courseSelection:add:result:$activityCode"
    fun splitOption(code: String?) = "courseSelection:splitOption:${code ?: "all"}"
}
