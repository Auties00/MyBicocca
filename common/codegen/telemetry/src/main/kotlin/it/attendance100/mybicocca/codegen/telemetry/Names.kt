package it.attendance100.mybicocca.codegen.telemetry

/** Turns the catalog's snake_case and camelCase names into each language's identifiers. */
internal object Names {
    /** `not_found` → `NOT_FOUND`. */
    fun screaming(snake: String): String = snake.uppercase()

    /** `career_pick` → `CareerPick`. */
    fun pascal(snake: String): String = snake.split('_').joinToString("") { it.replaceFirstChar(Char::uppercaseChar) }

    /** `not_found` → `notFound`. */
    fun camel(snake: String): String = pascal(snake).replaceFirstChar(Char::lowercaseChar)

    /** `maxDurationMs` → `MAX_DURATION_MS`. */
    fun screamingFromCamel(camel: String): String =
        camel.replace(Regex("([a-z0-9])([A-Z])"), "$1_$2").uppercase()

    /** `outcome` → `OUTCOMES`, the name of the list of an attribute's values. */
    fun plural(snake: String): String = screaming(snake) + if (snake.endsWith("s")) "ES" else "S"

    /**
     * [text] as the lines of a doc comment whose lines start with [prefix] (`" * "`, `"/// "`),
     * wrapped to stay within [width] columns at [indent] columns of indentation. A `*` and `/`
     * pair is broken up, so the text can't end the comment.
     */
    fun wrap(text: String, prefix: String, indent: Int, width: Int = 100): List<String> {
        val room = (width - indent - prefix.length).coerceAtLeast(20)
        val lines = mutableListOf<String>()
        var line = StringBuilder()
        for (word in text.replace("*/", "*∕").split(Regex("\\s+")).filter(String::isNotEmpty)) {
            if (line.isNotEmpty() && line.length + 1 + word.length > room) {
                lines += line.toString()
                line = StringBuilder()
            }
            if (line.isNotEmpty()) line.append(' ')
            line.append(word)
        }
        if (line.isNotEmpty()) lines += line.toString()
        return lines.map { (prefix + it).trimEnd() }
    }

    /** A `/** … */` comment at [indent] columns, on one line when it fits. */
    fun blockDoc(text: String, indent: Int, width: Int = 100): List<String> {
        val single = "/** ${text.replace("*/", "*∕").trim()} */"
        if (indent + single.length <= width) return listOf(single)
        return listOf("/**") + wrap(text, " * ", indent, width) + " */"
    }
}
