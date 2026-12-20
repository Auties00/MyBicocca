package it.attendance100.mybicocca.domain.model.courseselection

import com.google.common.truth.Truth.assertThat
import org.junit.Test

/** Partition codes, read for what they split. */
class PartitionCodeTest {

    @Test
    fun `T1 is a lecture stream`() {
        assertThat(PartitionCode.parse("T1")).isEqualTo(PartitionCode.Stream("T1"))
    }

    @Test
    fun `T1GEA is exercise group A of stream T1`() {
        val parsed = PartitionCode.parse("T1GEA") as PartitionCode.Group
        assertThat(parsed.stream).isEqualTo("T1")
        assertThat(parsed.kind).isEqualTo(PartitionGroupKind.Exercise)
        assertThat(parsed.letter).isEqualTo("A")
    }

    @Test
    fun `TUGLB is lab group B of the single stream`() {
        val parsed = PartitionCode.parse("TUGLB") as PartitionCode.Group
        assertThat(parsed.stream).isEqualTo("TU")
        assertThat(parsed.kind).isEqualTo(PartitionGroupKind.Lab)
        assertThat(parsed.letter).isEqualTo("B")
    }

    @Test
    fun `TUGCA is a field group and an unknown kind is a generic group`() {
        assertThat((PartitionCode.parse("TUGCA") as PartitionCode.Group).kind).isEqualTo(PartitionGroupKind.Field)
        assertThat((PartitionCode.parse("TUGTA") as PartitionCode.Group).kind).isEqualTo(PartitionGroupKind.Other)
    }

    @Test
    fun `a group keeps the digits after its letter and a site prefix as its stream`() {
        val copresence = PartitionCode.parse("TUGLA1") as PartitionCode.Group
        assertThat(copresence.letter).isEqualTo("A1")
        val site = PartitionCode.parse("BER_T5GEA") as PartitionCode.Group
        assertThat(site.stream).isEqualTo("BER_T5")
        assertThat(site.kind).isEqualTo(PartitionGroupKind.Exercise)
    }

    @Test
    fun `surname ranges, hospital sites, N0, TU and any other code are lecture streams`() {
        listOf("A-L", "M-Z", "BER_T5", "N0", "TU", "TUDID1", "T1A", "TUGTAA").forEach { code ->
            assertThat(PartitionCode.parse(code)).isEqualTo(PartitionCode.Stream(code))
        }
    }

    @Test
    fun `only N0 and TU are streams every student follows`() {
        assertThat(PartitionCode.isCommonStream("N0")).isTrue()
        assertThat(PartitionCode.isCommonStream("TU")).isTrue()
        assertThat(PartitionCode.isCommonStream("T1")).isFalse()
        assertThat(PartitionCode.isCommonStream("A-L")).isFalse()
    }
}
