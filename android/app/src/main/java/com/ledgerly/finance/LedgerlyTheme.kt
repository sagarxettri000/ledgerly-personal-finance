package com.ledgerly.finance

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val LedgerlyLight = lightColorScheme(
    primary = Color(0xFF30568A),
    onPrimary = Color.White,
    secondary = Color(0xFF399ED8),
    onSecondary = Color.White,
    background = Color(0xFFF7F9FC),
    surface = Color.White,
    onSurface = Color(0xFF171717),
    error = Color(0xFFBA1A1A),
)

private val LedgerlyDark = darkColorScheme(
    primary = Color(0xFF9FC3FF),
    secondary = Color(0xFF8CCBFA),
    background = Color(0xFF111827),
    surface = Color(0xFF182235),
    onSurface = Color(0xFFF3F4F6),
)

@Composable
fun LedgerlyTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) LedgerlyDark else LedgerlyLight,
        content = content,
    )
}
