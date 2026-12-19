package com.bookera.ranobereader

import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import android.util.Base64OutputStream
import android.view.KeyEvent
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
import androidx.core.content.IntentCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

internal fun readerBrightness(value: Float) = if (value == -1f) -1f else value.coerceIn(0.05f, 1f)

internal fun InputStream.copyBookTo(output: OutputStream, limit: Int) {
    val buffer = ByteArray(64 * 1024)
    var remaining = limit
    while (true) {
        val count = read(buffer)
        if (count == -1) return
        if (count > remaining) throw IOException("Book exceeds the $limit byte limit")
        output.write(buffer, 0, count)
        remaining -= count
    }
}

@CapacitorPlugin(name = "NativeReader")
class NativeReaderPlugin : Plugin() {
    private companion object {
        const val MAX_BOOK_BYTES = 16 * 1024 * 1024
        @Volatile var volumeNavigation = false
    }

    private var pendingUri: Uri? = null

    @PluginMethod
    fun setKeepScreenOn(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: return call.reject("enabled must be a boolean")
        activity.runOnUiThread {
            val window = activity.window
            if (enabled) window.addFlags(FLAG_KEEP_SCREEN_ON) else window.clearFlags(FLAG_KEEP_SCREEN_ON)
            call.resolve()
        }
    }

    @PluginMethod
    fun setVolumeKeyNavigation(call: PluginCall) {
        volumeNavigation = call.getBoolean("enabled") ?: return call.reject("enabled must be a boolean")
        call.resolve()
    }

    override fun handleOnDestroy() {
        volumeNavigation = false
    }

    fun handleVolumeKey(event: KeyEvent): Boolean {
        if (!volumeNavigation) return false
        val direction = when (event.keyCode) {
            KeyEvent.KEYCODE_VOLUME_UP -> "up"
            KeyEvent.KEYCODE_VOLUME_DOWN -> "down"
            else -> return false
        }
        if (event.action == KeyEvent.ACTION_UP) return true
        if (event.action != KeyEvent.ACTION_DOWN) return false
        execute { notifyListeners("volumeKey", JSObject().put("direction", direction)) }
        return true
    }

    @PluginMethod
    fun setBrightness(call: PluginCall) {
        val value = if (call.data.has("value") && call.data.isNull("value")) -1f
            else call.getFloat("value") ?: return call.reject("value must be a number or null")
        activity.runOnUiThread {
            val window = activity.window
            window.attributes = window.attributes.apply { screenBrightness = readerBrightness(value) }
            call.resolve()
        }
    }

    @PluginMethod
    fun getBrightness(call: PluginCall) {
        activity.runOnUiThread {
            call.resolve(JSObject().put("value", activity.window.attributes.screenBrightness.toDouble()))
        }
    }

    fun handleBookIntent(intent: Intent) {
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        val uri = when (intent.action) {
            Intent.ACTION_VIEW -> intent.data
            Intent.ACTION_SEND -> IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
                ?: intent.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri
                ?: intent.data
            else -> null
        } ?: return
        if (uri.scheme != ContentResolver.SCHEME_CONTENT && uri.scheme != ContentResolver.SCHEME_FILE) return

        // Serialize incoming intents with JS calls on Capacitor's plugin thread.
        execute {
            if (hasListeners("openFile")) deliverBook(uri, null) else pendingUri = uri
        }
    }

    @PluginMethod
    fun getPendingFile(call: PluginCall) {
        val uri = pendingUri ?: return call.resolve(JSObject())
        pendingUri = null
        deliverBook(uri, call)
    }

    private fun deliverBook(uri: Uri, call: PluginCall?) {
        try {
            val resolver = context.contentResolver
            val source = if (uri.scheme == ContentResolver.SCHEME_FILE) {
                // An exported activity must not expose private files via file://.
                val file = File(requireNotNull(uri.path)).canonicalFile
                require(file.path.startsWith("/storage/") && file.isFile) { "Expected a shared storage file" }
                Uri.fromFile(file)
            } else uri
            val name = displayName(resolver, source)
            val encoded = ByteArrayOutputStream()
            val stream = resolver.openInputStream(source) ?: throw IOException("Cannot open book")
            stream.use { input ->
                Base64OutputStream(encoded, Base64.NO_WRAP).use { input.copyBookTo(it, MAX_BOOK_BYTES) }
            }
            val data = JSObject().put("fileName", name).put("base64", encoded.toString("US-ASCII"))
            if (call != null) call.resolve(data) else notifyListeners("openFile", data)
        } catch (error: Exception) {
            val message = error.message ?: "Cannot read book"
            if (call != null) call.reject(message) else notifyListeners("openFileError", JSObject().put("message", message))
        }
    }

    private fun displayName(resolver: ContentResolver, uri: Uri): String {
        val fallback = uri.lastPathSegment?.substringAfterLast('/') ?: "book"
        if (uri.scheme != ContentResolver.SCHEME_CONTENT) return fallback
        val column = OpenableColumns.DISPLAY_NAME
        return try {
            resolver.query(uri, arrayOf(column), null, null, null)?.use { cursor ->
                val index = cursor.getColumnIndex(column)
                if (index >= 0 && cursor.moveToFirst()) cursor.getString(index) else null
            }?.takeIf { it.isNotBlank() } ?: fallback
        } catch (_: RuntimeException) {
            fallback
        }
    }
}
