package it.attendance100.mybicocca.domain.model.mensa

/**
 * The user's allergen selection, kept on the device only. A dish whose declared allergens
 * overlap [allergenIds] is flagged in the menus. With [hideMatchingDishes] on, one that contains
 * any of them is hidden, and one with traces only stays, flagged.
 */
data class MensaAllergenPreferences(
    val allergenIds: Set<Int> = emptySet(),
    val hideMatchingDishes: Boolean = false,
) {
    val isActive: Boolean get() = allergenIds.isNotEmpty()

    /**
     * Whether the user avoids gluten: any of the cereal allergens is selected. The names are read
     * from [allergens] when it is loaded, and the ids Compass has published so far cover the rest.
     */
    fun avoidsGluten(allergens: List<MensaAllergen> = emptyList()): Boolean {
        val glutenIds = allergens.filter { "glutine" in it.name.lowercase() }.map { it.id }.toSet() + KNOWN_GLUTEN_IDS
        return allergenIds.any { it in glutenIds }
    }

    private companion object {
        /** Grano, farro, khorasan, segale, orzo and avena. */
        val KNOWN_GLUTEN_IDS = setOf(37, 46, 47, 48, 49, 50)
    }
}

/** Whether the user asked not to see this dish. */
fun MensaDish.isHiddenBy(preferences: MensaAllergenPreferences): Boolean =
    preferences.hideMatchingDishes && allergenMatch(preferences) == MensaAllergenMatch.CONTAINS

/** How a dish relates to the allergens the user selected. */
enum class MensaAllergenMatch { NONE, TRACE, CONTAINS }

/** Every one of the user's allergens a dish holds: those it [contains] and those it may have [traces] of. */
data class MensaAllergenMatches(
    val contains: List<MensaAllergen> = emptyList(),
    val traces: List<MensaAllergen> = emptyList(),
) {
    /** The worse of the two, for what has room for one only, like a colour. */
    val worst: MensaAllergenMatch
        get() = when {
            contains.isNotEmpty() -> MensaAllergenMatch.CONTAINS
            traces.isNotEmpty() -> MensaAllergenMatch.TRACE
            else -> MensaAllergenMatch.NONE
        }
}

/**
 * Compares the dish's allergens with the user's selection. The menu's entry and the dish's own
 * [detail] can differ: what either of them names counts, and an allergen contained by one of them
 * isn't named among the traces as well.
 */
fun MensaDish.allergenMatches(
    preferences: MensaAllergenPreferences,
    detail: MensaDishDetail? = null,
): MensaAllergenMatches {
    fun own(vararg sources: List<MensaAllergen>?) = sources.flatMap { it.orEmpty() }
        .filter { it.id in preferences.allergenIds && !it.isFrozenNotice }
        .distinctBy { it.id }
    val contains = own(majorAllergens, detail?.majorAllergens)
    val traces = own(traceAllergens, detail?.traceAllergens).filterNot { trace -> contains.any { it.id == trace.id } }
    return MensaAllergenMatches(contains, traces)
}

/** The worst the dish holds for the user: [MensaAllergenMatch.CONTAINS] also when there are traces of another one. */
fun MensaDish.allergenMatch(preferences: MensaAllergenPreferences): MensaAllergenMatch =
    allergenMatches(preferences).worst
