package com.bookera.ranobereader

import java.io.ByteArrayOutputStream
import java.io.IOException
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class NativeReaderTest {
    @Test
    fun brightnessPreservesSystemDefaultAndClampsManualValues() {
        assertEquals(-1f, readerBrightness(-1f))
        assertEquals(0.05f, readerBrightness(0f))
        assertEquals(0.42f, readerBrightness(0.42f))
        assertEquals(1f, readerBrightness(2f))
    }

    @Test
    fun streamAtLimitIsCopiedWithoutTruncation() {
        val bytes = ByteArray(65537) { it.toByte() }
        val output = ByteArrayOutputStream()
        bytes.inputStream().copyBookTo(output, bytes.size)
        assertArrayEquals(bytes, output.toByteArray())
    }

    @Test
    fun oversizedStreamFailsEvenWithoutSizeMetadata() {
        val output = ByteArrayOutputStream()
        assertThrows(IOException::class.java) {
            ByteArray(65537).inputStream().copyBookTo(output, 65536)
        }
    }
}
