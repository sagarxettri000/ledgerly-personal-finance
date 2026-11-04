package com.ledgerly.finance

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AmountParsingTest {
    @Test
    fun parsesCurrencyMinorUnits() {
        assertEquals(12345L, parseMinorAmount("123.45", 2))
        assertEquals(123L, parseMinorAmount("123", 0))
        assertEquals(1230L, parseMinorAmount("12.3", 2))
    }

    @Test
    fun rejectsInvalidOrUnrepresentableAmounts() {
        assertNull(parseMinorAmount("", 2))
        assertNull(parseMinorAmount("1.234", 2))
        assertNull(parseMinorAmount("-1", 2))
        assertNull(parseMinorAmount("0", 2))
        assertNull(parseMinorAmount("90071992547409.92", 2))
        assertNull(parseMinorAmount("1", 7))
    }
}
