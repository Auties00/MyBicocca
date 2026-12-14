package it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.ext

import com.google.common.truth.Truth.assertThat
import org.junit.Test

class ItalianTitleCaseTest {

    @Test
    fun `a single numeral at the end is upper case`() {
        assertThat(italianTitleCase("ALGEBRA I")).isEqualTo("Algebra I")
        assertThat(italianTitleCase("ANALISI MATEMATICA I")).isEqualTo("Analisi Matematica I")
        assertThat(italianTitleCase("MATEMATICA II")).isEqualTo("Matematica II")
    }

    @Test
    fun `the article i stays lower case inside a name`() {
        assertThat(italianTitleCase("STORIA E I SUOI METODI")).isEqualTo("Storia e i Suoi Metodi")
    }
}
