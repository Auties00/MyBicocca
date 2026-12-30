package it.attendance100.mybicocca.domain.model.mensa

/**
 * A dish's own details. [detail] is the last copy read: it stays while a new one is asked for, and
 * when that fails.
 */
sealed interface MensaDishDetailState {
    val detail: MensaDishDetail?

    data class Loading(override val detail: MensaDishDetail? = null) : MensaDishDetailState
    data class Loaded(override val detail: MensaDishDetail) : MensaDishDetailState
    data class Failed(override val detail: MensaDishDetail? = null) : MensaDishDetailState
}

/** Why the allergens named for a dish may not be all of them. */
enum class MensaAllergenGap {
    /** The dish's own details are on their way. */
    LOADING,

    /** The dish's own details couldn't be read. */
    NOT_LOADED,

    /** The canteen answered, but without a list of allergens, or with one that can't be read. */
    MISSING,
}

/**
 * The allergens of a dish, from the menu's entry and from the dish's own details. The two can
 * differ: what either of them names counts, and an allergen contained by one of them isn't among
 * the traces as well.
 */
data class MensaDishAllergens(
    val contains: List<MensaAllergen>,
    val traces: List<MensaAllergen>,
    val gap: MensaAllergenGap?,
    /** The canteen's note on frozen ingredients, listed among the allergens without being one. */
    val frozenNotice: MensaAllergen?,
    /** Both sources were read whole, and neither names an allergen. */
    val declaresNone: Boolean,
) {
    /** Those the user chose, and what isn't known, which only matters to who chose any. */
    fun matches(preferences: MensaAllergenPreferences): MensaAllergenMatches = MensaAllergenMatches(
        contains = contains.filter { it.id in preferences.allergenIds },
        traces = traces.filter { it.id in preferences.allergenIds },
        gap = gap.takeIf { preferences.isActive },
    )
}

/** The one place that joins the menu's entry with the dish's own [details]; null when these were never asked for. */
fun MensaDish.allergens(details: MensaDishDetailState? = null): MensaDishAllergens {
    val detail = details?.detail
    val (notices, contains) = (majorAllergens.orEmpty() + detail?.majorAllergens.orEmpty())
        .distinctBy { it.id }
        .partition { it.isFrozenNotice }
    val traces = (traceAllergens.orEmpty() + detail?.traceAllergens.orEmpty())
        .distinctBy { it.id }
        .filterNot { trace -> trace.isFrozenNotice || contains.any { it.id == trace.id } }
    val named = contains.isNotEmpty() || traces.isNotEmpty()

    val missing = majorAllergens == null || traceAllergens == null ||
        detail != null && (detail.majorAllergens == null || detail.traceAllergens == null)
    // An ingredient's ids say too little to warn by, but enough not to say "none".
    val inIngredients = detail != null && !named && (
        detail.ingredients == null ||
            detail.ingredients.any { it.allergenIds == null || !notices.map { notice -> notice.id }.containsAll(it.allergenIds) }
        )
    // Said as "the menu's only", which an old copy that names allergens makes untrue.
    val oldNames = (detail?.majorAllergens.orEmpty() + detail?.traceAllergens.orEmpty()).any { !it.isFrozenNotice }
    val gap = when {
        missing -> MensaAllergenGap.MISSING
        details is MensaDishDetailState.Loading -> MensaAllergenGap.LOADING
        details is MensaDishDetailState.Failed && !oldNames -> MensaAllergenGap.NOT_LOADED
        inIngredients -> MensaAllergenGap.MISSING
        else -> null
    }
    return MensaDishAllergens(
        contains = contains,
        traces = traces,
        gap = gap,
        frozenNotice = notices.firstOrNull(),
        declaresNone = !named && details is MensaDishDetailState.Loaded && gap == null,
    )
}

/**
 * This dish as part of an order already placed, where the canteen may not send its lists. Once the
 * dish's own [details] are there they tell, so a list the order lacks no longer counts as missing;
 * otherwise the page would say so for good.
 */
fun MensaDish.placed(details: MensaDishDetailState?): MensaDish =
    if (details !is MensaDishDetailState.Loaded) this
    else copy(majorAllergens = majorAllergens.orEmpty(), traceAllergens = traceAllergens.orEmpty())
