package com.ledgerly.finance.data

import android.content.Context
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import org.json.JSONObject

class SecureCookieJar(context: Context) : CookieJar {
    private val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
    private val crypto = KeystoreCrypto()

    @Synchronized
    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        val session = cookies.lastOrNull { it.name == SESSION_COOKIE } ?: return
        if (!session.matches(url)) return
        if (session.expiresAt <= System.currentTimeMillis()) {
            clear()
            return
        }

        val json = JSONObject()
            .put("name", session.name)
            .put("value", session.value)
            .put("domain", session.domain)
            .put("hostOnly", session.hostOnly)
            .put("path", session.path)
            .put("expiresAt", session.expiresAt)
            .put("secure", session.secure)
            .put("httpOnly", session.httpOnly)
            .toString()
            .toByteArray(Charsets.UTF_8)
        preferences.edit().putString(COOKIE_KEY, crypto.encode(crypto.encrypt(json))).apply()
    }

    @Synchronized
    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        val encoded = preferences.getString(COOKIE_KEY, null) ?: return emptyList()
        return try {
            val saved = JSONObject(String(crypto.decrypt(crypto.decode(encoded)), Charsets.UTF_8))
            val expiresAt = saved.getLong("expiresAt")
            if (expiresAt <= System.currentTimeMillis()) {
                clear()
                return emptyList()
            }

            val builder = Cookie.Builder()
                .name(saved.getString("name"))
                .value(saved.getString("value"))
                .path(saved.getString("path"))
                .expiresAt(expiresAt)
            if (saved.getBoolean("hostOnly")) {
                builder.hostOnlyDomain(saved.getString("domain"))
            } else {
                builder.domain(saved.getString("domain"))
            }
            if (saved.getBoolean("secure")) builder.secure()
            if (saved.getBoolean("httpOnly")) builder.httpOnly()
            listOf(builder.build()).filter { it.matches(url) }
        } catch (_: Exception) {
            clear()
            emptyList()
        }
    }

    @Synchronized
    fun clear() {
        preferences.edit().remove(COOKIE_KEY).apply()
    }

    private companion object {
        const val PREFERENCES = "ledgerly_session"
        const val COOKIE_KEY = "encrypted_cookie"
        const val SESSION_COOKIE = "ledgerly_session"
    }
}
