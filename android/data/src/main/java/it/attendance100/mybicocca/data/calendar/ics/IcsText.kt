package it.attendance100.mybicocca.data.calendar.ics

/** One iCalendar content line: `NAME;PARAM=value:VALUE`, with the name and parameter names upper-cased. */
internal data class IcsLine(val name: String, val params: Map<String, String>, val value: String)

/** The text layer of RFC 5545: line folding, TEXT escaping and content line syntax. */
internal object IcsText {

    private const val LINE_OCTETS = 75
    private val BOM = byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte())

    /**
     * The logical lines of a file. Folds are joined on the bytes, before decoding, because a fold
     * may split a multi-byte character; a fold is CRLF or LF followed by one space or tab, which is
     * removed with it. A leading BOM is dropped and lines may end in CRLF or LF.
     */
    fun lines(bytes: ByteArray): List<String> {
        val start = if (bytes.size >= 3 && bytes[0] == BOM[0] && bytes[1] == BOM[1] && bytes[2] == BOM[2]) 3 else 0
        val out = java.io.ByteArrayOutputStream(bytes.size)
        var i = start
        while (i < bytes.size) {
            val b = bytes[i]
            val breakLength = when {
                b == CR && i + 1 < bytes.size && bytes[i + 1] == LF -> 2
                b == LF -> 1
                else -> 0
            }
            if (breakLength > 0 && i + breakLength < bytes.size && bytes[i + breakLength].let { it == SPACE || it == TAB }) {
                i += breakLength + 1
                continue
            }
            out.write(b.toInt())
            i++
        }
        return out.toString(Charsets.UTF_8.name()).split('\n').map { it.removeSuffix("\r") }
    }

    /** Splits a content line; null for a line with no colon. Quoted parameter values may hold ':' and ';'. */
    fun parse(line: String): IcsLine? {
        var quoted = false
        var colon = -1
        for ((index, char) in line.withIndex()) {
            if (char == '"') quoted = !quoted
            if (char == ':' && !quoted) {
                colon = index
                break
            }
        }
        if (colon < 0) return null
        val head = splitUnquoted(line.substring(0, colon), ';')
        val params = LinkedHashMap<String, String>()
        for (param in head.drop(1)) {
            val equals = param.indexOf('=')
            if (equals <= 0) continue
            // The first of a repeated parameter wins, as on the web.
            params.putIfAbsent(param.substring(0, equals).trim().uppercase(), param.substring(equals + 1).trim().removeSurrounding("\""))
        }
        return IcsLine(head.first().trim().uppercase(), params, line.substring(colon + 1))
    }

    private fun splitUnquoted(text: String, separator: Char): List<String> {
        val parts = mutableListOf<String>()
        val current = StringBuilder()
        var quoted = false
        for (char in text) {
            if (char == '"') quoted = !quoted
            if (char == separator && !quoted) {
                parts += current.toString()
                current.clear()
            } else {
                current.append(char)
            }
        }
        parts += current.toString()
        return parts
    }

    /** Undoes TEXT escaping: `\\`, `\;`, `\,`, `\n` and `\N`. */
    fun unescape(value: String): String {
        if ('\\' !in value) return value
        val out = StringBuilder(value.length)
        var i = 0
        while (i < value.length) {
            val char = value[i]
            if (char == '\\' && i + 1 < value.length) {
                val next = value[i + 1]
                out.append(if (next == 'n' || next == 'N') '\n' else next)
                i += 2
            } else {
                out.append(char)
                i++
            }
        }
        return out.toString()
    }

    fun escape(value: String): String = buildString(value.length) {
        for (char in value.replace("\r\n", "\n").replace('\r', '\n')) {
            when (char) {
                '\\' -> append("\\\\")
                ';' -> append("\\;")
                ',' -> append("\\,")
                '\n' -> append("\\n")
                else -> append(char)
            }
        }
    }

    /**
     * Folds a line to 75 octets: the first piece holds up to 75, every continuation a space and up
     * to 74 more. Never splits a character. Pieces are joined with CRLF and a space.
     */
    fun fold(line: String): String {
        val pieces = mutableListOf<String>()
        val current = StringBuilder()
        var octets = 0
        var limit = LINE_OCTETS
        var i = 0
        while (i < line.length) {
            val codePoint = line.codePointAt(i)
            val size = utf8Length(codePoint)
            if (octets + size > limit) {
                pieces += current.toString()
                current.clear()
                octets = 0
                limit = LINE_OCTETS - 1
            }
            current.appendCodePoint(codePoint)
            octets += size
            i += Character.charCount(codePoint)
        }
        pieces += current.toString()
        return pieces.joinToString("\r\n ")
    }

    private fun utf8Length(codePoint: Int) = when {
        codePoint < 0x80 -> 1
        codePoint < 0x800 -> 2
        codePoint < 0x10000 -> 3
        else -> 4
    }

    private const val CR = '\r'.code.toByte()
    private const val LF = '\n'.code.toByte()
    private const val SPACE = ' '.code.toByte()
    private const val TAB = '\t'.code.toByte()
}
