package it.attendance100.mybicocca.ui.screen.elearning.subscreen.addCourse.state

import java.util.Locale

/**
 * Display names for the catalog's sections, areas and recurring categories. The catalog ships in
 * one language, mostly Italian, so [English] translates the names it knows and leaves the rest
 * (degree programmes, courses, one-off categories) as Moodle has them.
 *
 * For display only: ids, accents and artwork key on the original name.
 */
enum class CatalogNames {
    Original {
        override fun display(name: String) = name
    },
    English {
        override fun display(name: String) = translate(name) ?: name
    };

    abstract fun display(name: String): String

    companion object {
        fun forLocale(locale: Locale): CatalogNames =
            if (locale.language == Locale.ENGLISH.language) English else Original
    }
}

private const val YEARS = """\d{4}\s*[-/]\s*\d{2,4}"""

private val YearOfCourse = Regex("""(\d)° anno( \(\d+° Cycle\))?""", RegexOption.IGNORE_CASE)
private val FromYearOfCourse = Regex("""(?:Dal|Da) (\d)° anno""", RegexOption.IGNORE_CASE)
private val AcademicYear = Regex("""(?:(.+?)( -)? )?A\.A\. ($YEARS)""")
private val Edition = Regex("""Edizione ($YEARS)( \([IVX]+ Ed\.\))?""")
private val SingleCycle = Regex("""Corso di Laurea Magistrale a Ciclo Unico \((\d) anni\)""")

private fun translate(name: String): String? {
    val trimmed = name.trim()
    EnglishNames[trimmed.lowercase(Locale.ROOT)]?.let { return it }
    YearOfCourse.matchEntire(trimmed)?.let { return "Year ${it.groupValues[1]}${it.groupValues[2]}" }
    FromYearOfCourse.matchEntire(trimmed)?.let { return "From year ${it.groupValues[1]}" }
    Edition.matchEntire(trimmed)?.let { return "Edition ${it.groupValues[1]}${it.groupValues[2]}" }
    SingleCycle.matchEntire(trimmed)?.let { return "Single-Cycle Master's Degree (${it.groupValues[1]} years)" }
    AcademicYear.matchEntire(trimmed)?.let { match ->
        val (label, dash, years) = match.destructured
        if (label.isEmpty()) return "A.Y. $years"
        return translate(label)?.let { "$it$dash A.Y. $years" }
    }
    return null
}

/** Keyed by the lowercase original, since the catalog repeats names with different casing. */
val EnglishNames: Map<String, String> = mapOf(
    // Sections
    "didattica online" to "Online teaching",
    "post-laurea" to "Postgraduate",
    "altre attività" to "Other activities",

    // Areas
    "area economico-statistica" to "Economics and Statistics",
    "area giuridica" to "Law",
    "area medica, chirurgica e dei servizi clinici" to "Medicine, Surgery and Clinical Services",
    "area psicologica" to "Psychology",
    "area di scienze della formazione" to "Education",
    "area di scienze" to "Science",
    "area sociologica" to "Sociology",
    "alta formazione - bicocca academy" to "Advanced training - Bicocca Academy",
    "scuola di dottorato di ricerca" to "Doctoral School",
    "formazione insegnanti" to "Teacher training",
    "scuole di specializzazione" to "Specialisation Schools",
    "formazione tutor" to "Tutor training",
    "idoneità linguistica e informatica" to "Language and IT proficiency",
    "altre attività formative" to "Other learning activities",
    "area sanitaria" to "Healthcare",
    "area medico sanitaria" to "Medicine and Healthcare",
    "area scientifica" to "Science",
    "area umanistico sociale" to "Humanities and Social Sciences",
    "area economico-statistica giuridica" to "Economics, Statistics and Law",

    // Kinds of programme
    "corso di laurea triennale" to "Bachelor's Degree",
    "corso di laurea magistrale" to "Master's Degree",
    "scuola di specializzazione" to "Specialisation School",
    "corsi di studio disattivati" to "Discontinued programmes",
    "semestre filtro" to "Filter semester",
    "master e corsi di perfezionamento" to "Master and advanced courses",
    "formazione manageriale e professionale" to "Management and professional training",
    "corsi di perfezionamento" to "Advanced courses",
    "corsi di formazione" to "Training courses",
    "corsi executive" to "Executive courses",
    "didattica interdisciplinare" to "Interdisciplinary teaching",
    "didattica corsi di dottorato" to "PhD programme teaching",
    "corso di specializzazione per il sostegno agli alunni con disabilità" to
        "Specialisation course in support for pupils with disabilities",
    "percorso universitario e accademico di formazione iniziale dei docenti delle scuole secondarie di 1° e 2° grado (60, 30 cfu)" to
        "Initial training for lower and upper secondary school teachers (60, 30 CFU)",

    // Recurring categories
    "insegnamenti" to "Courses",
    "insegnamenti comuni" to "Shared courses",
    "corsi" to "Courses",
    "corsi trasversali" to "Cross-disciplinary courses",
    "corsi disciplinari" to "Subject courses",
    "informazioni generali" to "General information",
    "informazioni generali del corso di studi" to "General programme information",
    "tutorato per le matricole" to "Tutoring for first-year students",
    "tutorato per matricole" to "Tutoring for first-year students",
    "tutorato matricole" to "Tutoring for first-year students",
    "tutorato primo anno" to "First-year tutoring",
    "tutorato i° anno" to "First-year tutoring",
    "tutorato secondo anno" to "Second-year tutoring",
    "tutorato secondo e terzo anno" to "Second- and third-year tutoring",
    "tutorato in itinere" to "Ongoing tutoring",
    "tutorato peer to peer" to "Peer-to-peer tutoring",
    "tutorato peer-to-peer" to "Peer-to-peer tutoring",
    "tutoring tesi di laurea" to "Thesis tutoring",
    "tutoring percorso tesi" to "Thesis tutoring",
    "didattica tutoriale" to "Tutorial teaching",
    "lezioni" to "Lectures",
    "laboratori" to "Laboratories",
    "tirocini" to "Internships",
    "tirocinio" to "Internship",
    "tirocinio indiretto" to "Indirect internship",
    "tirocinio tic" to "ICT internship",
    "ccd, commissioni ed altri organi didattici" to "CCD, committees and other teaching bodies",
    "commissioni paritetiche" to "Joint committees",
    "consiglio della scuola" to "School council",
    "cel - collaboratori linguistici" to "CEL - Language assistants",
    "attività a scelta dello studente" to "Student elective activities",
    "attività didattiche extracurriculari" to "Extracurricular teaching activities",
    "altre attività trasversali" to "Other cross-disciplinary activities",
    "seminari trasversali" to "Cross-disciplinary seminars",
    "o.f.a. - obblighi formativi aggiuntivi" to "OFA - Additional learning requirements",
    "laboratorio di recupero ofa (obbligo formativo aggiuntivo) per le matricole" to
        "OFA (additional learning requirements) catch-up lab for first-year students",
    "richiami di matematica" to "Maths refresher",
    "prerequisiti" to "Prerequisites",
    "primo anno" to "First year",
    "secondo anno" to "Second year",
    "primo grado" to "Lower secondary",
    "secondo grado" to "Upper secondary",
    "infanzia e primaria" to "Preschool and primary",
    "curriculum: arabo" to "Curriculum: Arabic",
    "curriculum: cinese" to "Curriculum: Chinese",
    "curriculum: giapponese" to "Curriculum: Japanese",
    "piano didattico" to "Teaching plan",
    "segreteria" to "Administration office",
    "segreteria didattica" to "Teaching administration office",
    "idoneità inglese b1/b2 e informatica livello base e avanzato" to
        "English B1/B2 and basic and advanced IT proficiency",
    "idoneità informatica d'ateneo: certificazione icdl" to "University IT proficiency: ICDL certification",
    "idoneità linguistica: rosetta stone" to "Language proficiency: Rosetta Stone",

    // Other learning activities
    "biblioteca" to "Library",
    "formazione continua per il personale docente e tecnico-amministrativo" to
        "Continuing education for teaching and administrative staff",
    "presidio della qualità (pqa) - didattica" to "Quality assurance (PQA) - Teaching",
    "salute e sicurezza nei luoghi di lavoro" to "Workplace health and safety",
    "informazioni, formazione e documentazione (per docenti e pta)" to
        "Information, training and documents (for teaching and administrative staff)",
    "informazioni, formazione e documentazione (per gli studenti)" to
        "Information, training and documents (for students)",
    "progetti e gruppi di lavoro" to "Projects and working groups",

    // Bbetween topics
    "accessibilità linguistica e inclusione" to "Language accessibility and inclusion",
    "finanza e sostenibilità aziendale" to "Finance and corporate sustainability",
    "politiche" to "Policies",
    "risorse naturali, energia, fonti rinnovabili e cambiamento climatico" to
        "Natural resources, energy, renewables and climate change",
    "tecnologia/digitale" to "Technology/Digital",
    "comportamenti sostenibili" to "Sustainable behaviour",
    "dati e misure" to "Data and measurement",
)
