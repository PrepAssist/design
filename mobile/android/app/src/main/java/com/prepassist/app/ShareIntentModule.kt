package com.prepassist.app

import android.app.Activity
import android.content.ContentResolver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Log
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.TimeUnit
import java.util.regex.Pattern

data class SharedFileInfo(
    val uri: String,
    val name: String,
    val mimeType: String,
    val size: Double
) {
    fun toWritableMap(): WritableMap {
        val map = Arguments.createMap()
        map.putString("uri", uri)
        map.putString("name", name)
        map.putString("mimeType", mimeType)
        map.putDouble("size", size)
        return map
    }
}

data class SharePayloadData(
    val type: String,
    val text: String? = null,
    val subject: String? = null,
    val url: String? = null,
    val files: List<SharedFileInfo> = emptyList()
) {
    fun toWritableMap(): WritableMap {
        val map = Arguments.createMap()
        map.putString("type", type)
        if (!text.isNullOrBlank()) map.putString("text", text)
        if (!subject.isNullOrBlank()) map.putString("subject", subject)
        if (!url.isNullOrBlank()) map.putString("url", url)

        val arr = Arguments.createArray()
        for (f in files) {
            arr.pushMap(f.toWritableMap())
        }
        map.putArray("files", arr)
        return map
    }
}

class ShareIntentModule(private val reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    init {
        instance = this
    }

    companion object {
        const val NAME = "ShareIntentModule"
        private const val TAG = "ShareIntentModule"
        private val shareExecutor = Executors.newSingleThreadExecutor()
        private val ioExecutor = Executors.newCachedThreadPool()
        @Volatile
        private var pendingData: SharePayloadData? = null
        @Volatile
        private var pendingFuture: Future<*>? = null
        @Volatile
        private var instance: ShareIntentModule? = null
        @Volatile
        private var listenerCount: Int = 0

        private data class IntentSnapshot(
            val action: String,
            val intentType: String?,
            val text: String?,
            val subject: String?,
            val singleUri: Uri?,
            val multiUris: List<Uri>,
            val clipUris: List<Uri>,
            val clipTexts: List<String>,
        )

        private fun snapshotIntent(intent: Intent): IntentSnapshot? {
            val action = intent.action ?: return null
            if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) {
                return null
            }
            val singleUri = if (action == Intent.ACTION_SEND) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(Intent.EXTRA_STREAM)
                }
            } else null

            val multiUris = if (action == Intent.ACTION_SEND_MULTIPLE) {
                val list = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
                }
                list?.toList() ?: emptyList()
            } else emptyList()

            val clipUris = mutableListOf<Uri>()
            val clipTexts = mutableListOf<String>()
            intent.clipData?.let { cd ->
                for (i in 0 until cd.itemCount) {
                    val item = cd.getItemAt(i)
                    item.uri?.let { clipUris.add(it) }
                    item.text?.toString()?.takeIf { it.isNotBlank() }?.let { clipTexts.add(it) }
                }
            }

            return IntentSnapshot(
                action = action,
                intentType = intent.type,
                text = intent.getStringExtra(Intent.EXTRA_TEXT),
                subject = intent.getStringExtra(Intent.EXTRA_SUBJECT),
                singleUri = singleUri,
                multiUris = multiUris,
                clipUris = clipUris,
                clipTexts = clipTexts,
            )
        }

        fun handleActivityIntent(intent: Intent?, activity: Activity) {
            if (intent == null) return
            val snapshot = snapshotIntent(intent) ?: return
            val appContext = activity.applicationContext

            try {
                intent.action = Intent.ACTION_MAIN
            } catch (_: Exception) {
            }

            pendingFuture = shareExecutor.submit {
                val data = parseSnapshot(snapshot, appContext) ?: return@submit
                pendingData = data

                val instCtx = instance?.reactContext
                if (listenerCount > 0 && instCtx != null && instCtx.hasActiveReactInstance()) {
                    try {
                        instCtx
                            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                            ?.emit("onShareIntentReceived", data.toWritableMap())
                        pendingData = null
                        return@submit
                    } catch (e: Exception) {
                        Log.e(TAG, "Error emitting via instance reactContext", e)
                    }
                }

                val app = activity.application as? MainApplication
                val rContext = app?.reactHost?.currentReactContext
                if (listenerCount > 0 && rContext != null && rContext.hasActiveReactInstance()) {
                    try {
                        rContext
                            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                            ?.emit("onShareIntentReceived", data.toWritableMap())
                        pendingData = null
                    } catch (e: Exception) {
                        Log.e(TAG, "Error emitting via reactHost", e)
                    }
                }
            }
        }

        fun parseIntent(intent: Intent?, context: Context): SharePayloadData? {
            if (intent == null) return null
            val snapshot = snapshotIntent(intent) ?: return null
            return parseSnapshot(snapshot, context)
        }

        private fun extractWebUrl(raw: String?): String? {
            if (raw.isNullOrBlank()) return null
            val urlPattern = Pattern.compile("https?://[\\w\\-._~:/?#\\[\\]@!$&'()*+,;=%]+")
            val matcher = urlPattern.matcher(raw)
            if (matcher.find()) {
                return matcher.group(0)?.replace("[.,;:!)]+$".toRegex(), "")
            }
            val trimmed = raw.trim()
            if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
                return trimmed
            }
            if (trimmed.startsWith("www.")) {
                return "https://$trimmed"
            }
            return null
        }

        private fun parseSnapshot(snapshot: IntentSnapshot, context: Context): SharePayloadData? {
            val text = snapshot.text
            val subject = snapshot.subject
            var extractedUrl: String? = extractWebUrl(text)
            val fileList = mutableListOf<SharedFileInfo>()

            if (snapshot.action == Intent.ACTION_SEND) {
                if (snapshot.singleUri != null) {
                    val u = snapshot.singleUri
                    if (u.scheme == "http" || u.scheme == "https") {
                        if (extractedUrl == null) extractedUrl = u.toString()
                    } else {
                        processUri(u, context, snapshot.intentType)?.let { fileList.add(it) }
                    }
                }

                if (fileList.isEmpty()) {
                    for (u in snapshot.clipUris) {
                        if (u.scheme == "http" || u.scheme == "https") {
                            if (extractedUrl == null) extractedUrl = u.toString()
                        } else {
                            processUri(u, context, snapshot.intentType)?.let { fileList.add(it) }
                        }
                    }
                }

                if (extractedUrl == null) {
                    for (clipText in snapshot.clipTexts) {
                        extractedUrl = extractWebUrl(clipText)
                        if (extractedUrl != null) break
                    }
                }
            } else if (snapshot.action == Intent.ACTION_SEND_MULTIPLE) {
                val urisToProcess = if (snapshot.multiUris.isNotEmpty()) snapshot.multiUris else snapshot.clipUris
                for (u in urisToProcess) {
                    if (u.scheme == "http" || u.scheme == "https") {
                        if (extractedUrl == null) extractedUrl = u.toString()
                    } else {
                        processUri(u, context, snapshot.intentType)?.let { fileList.add(it) }
                    }
                }
            }

            // Files always take priority over caption/promotional URLs in EXTRA_TEXT.
            val detectedType = when {
                fileList.isNotEmpty() -> {
                    val hasImage = fileList.any { it.mimeType.startsWith("image/") }
                    if (hasImage) "image" else "document"
                }
                !extractedUrl.isNullOrBlank() -> "link"
                !text.isNullOrBlank() -> "text"
                else -> null
            } ?: return null

            return SharePayloadData(
                type = detectedType,
                text = text,
                subject = subject,
                url = extractedUrl,
                files = fileList
            )
        }

        private fun processUri(uri: Uri, context: Context, fallbackMime: String?): SharedFileInfo? {
            try {
                val resolver: ContentResolver = context.contentResolver
                var displayName = "shared_file_${System.currentTimeMillis()}"
                var size: Long = 0
                val mimeType = resolver.getType(uri) ?: fallbackMime ?: "application/octet-stream"

                try {
                    resolver.query(uri, null, null, null, null)?.use { cursor ->
                        if (cursor.moveToFirst()) {
                            val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                            val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
                            if (nameIndex != -1) {
                                val name = cursor.getString(nameIndex)
                                if (!name.isNullOrBlank()) displayName = name
                            }
                            if (sizeIndex != -1) {
                                size = cursor.getLong(sizeIndex)
                            }
                        }
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Could not query cursor for URI: $uri", e)
                }

                if (displayName.startsWith("shared_file_")) {
                    uri.lastPathSegment?.takeIf { it.isNotBlank() }?.let { displayName = File(it).name }
                }
                if (!displayName.contains(".")) {
                    when {
                        mimeType.contains("pdf") -> displayName += ".pdf"
                        mimeType.contains("png") -> displayName += ".png"
                        mimeType.contains("jpeg") || mimeType.contains("jpg") -> displayName += ".jpg"
                        mimeType.contains("webp") -> displayName += ".webp"
                        mimeType.contains("heic") || mimeType.contains("heif") -> displayName += ".heic"
                        mimeType.contains("bmp") -> displayName += ".bmp"
                        mimeType.contains("wordprocessingml") || mimeType.contains("docx") -> displayName += ".docx"
                        mimeType.contains("msword") || mimeType.contains("doc") -> displayName += ".doc"
                        mimeType.contains("rtf") -> displayName += ".rtf"
                        mimeType.startsWith("text/plain") -> displayName += ".txt"
                    }
                }

                val targetDir = File(context.cacheDir, "shared_files")
                if (!targetDir.exists()) targetDir.mkdirs()

                val uniquePrefix = java.util.UUID.randomUUID().toString().substring(0, 8)
                val safeFileName = "${uniquePrefix}_${displayName.replace("[^a-zA-Z0-9._-]".toRegex(), "_")}"
                val targetFile = File(targetDir, safeFileName)

                var inputStream: InputStream? = null
                try {
                    inputStream = resolver.openInputStream(uri)
                } catch (_: Exception) {
                    if (uri.scheme == "file" && uri.path != null) {
                        val srcFile = File(uri.path!!)
                        if (srcFile.exists()) inputStream = FileInputStream(srcFile)
                    }
                }

                if (inputStream != null) {
                    inputStream.use { input ->
                        FileOutputStream(targetFile).use { output -> input.copyTo(output) }
                    }
                } else if (uri.scheme == "file" && uri.path != null) {
                    val srcFile = File(uri.path!!)
                    if (srcFile.exists()) srcFile.copyTo(targetFile, overwrite = true)
                }

                if (!targetFile.exists() || targetFile.length() <= 0L) {
                    Log.w(TAG, "Shared URI produced empty or unreadable file: $uri")
                    return null
                }
                val finalSize = targetFile.length().toDouble()
                return SharedFileInfo(Uri.fromFile(targetFile).toString(), displayName, mimeType, finalSize)
            } catch (e: Exception) {
                Log.e(TAG, "Error processing shared URI: $uri", e)
                return null
            }
        }
    }

    override fun getName(): String = NAME

    override fun invalidate() {
        if (instance === this) {
            instance = null
        }
        super.invalidate()
    }

    @ReactMethod
    fun getInitialShareIntent(promise: Promise) {
        ioExecutor.execute {
            try {
                try {
                    pendingFuture?.get(5, TimeUnit.SECONDS)
                } catch (_: Exception) {
                }
                pendingData?.let { data ->
                    pendingData = null
                    try { reactContext.currentActivity?.intent?.action = Intent.ACTION_MAIN } catch (_: Exception) {}
                    promise.resolve(data.toWritableMap())
                    return@execute
                }
                val activity: Activity? = reactContext.currentActivity
                val intent = activity?.intent
                if (intent != null) {
                    val action = intent.action
                    if (action == Intent.ACTION_SEND || action == Intent.ACTION_SEND_MULTIPLE) {
                        val data = parseIntent(intent, activity.applicationContext)
                        try { intent.action = Intent.ACTION_MAIN } catch (_: Exception) {}
                        if (data != null) {
                            promise.resolve(data.toWritableMap())
                            return@execute
                        }
                    }
                }
                promise.resolve(null)
            } catch (e: Exception) {
                promise.reject("SHARE_INTENT_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun clearShareIntent() {
        pendingData = null
        try { reactContext.currentActivity?.intent?.action = Intent.ACTION_MAIN } catch (_: Exception) {}
    }

    @ReactMethod
    fun savePdfToDownloads(base64Data: String, fileName: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val bytes = android.util.Base64.decode(base64Data, android.util.Base64.DEFAULT)
                var cleanFileName = fileName.trim()
                if (!cleanFileName.endsWith(".pdf", ignoreCase = true)) cleanFileName += ".pdf"

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val contentValues = ContentValues().apply {
                        put(MediaStore.MediaColumns.DISPLAY_NAME, cleanFileName)
                        put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf")
                        put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                        put(MediaStore.MediaColumns.IS_PENDING, 1)
                    }
                    val resolver = reactContext.contentResolver
                    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, contentValues)
                        ?: throw Exception("Could not create MediaStore entry in Downloads")
                    try {
                        resolver.openOutputStream(uri)?.use {
                            it.write(bytes)
                            it.flush()
                        } ?: throw Exception("Could not open output stream for Downloads URI")
                        contentValues.clear()
                        contentValues.put(MediaStore.MediaColumns.IS_PENDING, 0)
                        resolver.update(uri, contentValues, null, null)
                    } catch (writeErr: Exception) {
                        try { resolver.delete(uri, null, null) } catch (_: Exception) {}
                        throw writeErr
                    }

                    val result = Arguments.createMap().apply {
                        putString("uri", uri.toString())
                        putString("path", Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS).absolutePath + "/" + cleanFileName)
                        putString("name", cleanFileName)
                        putBoolean("success", true)
                    }
                    promise.resolve(result)
                } else {
                    if (androidx.core.content.ContextCompat.checkSelfPermission(
                            reactContext,
                            android.Manifest.permission.WRITE_EXTERNAL_STORAGE
                        ) != android.content.pm.PackageManager.PERMISSION_GRANTED
                    ) {
                        promise.reject("PERMISSION_DENIED", "Storage permission is required to save PDF on this Android version.")
                        return@execute
                    }
                    val downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                    if (!downloadsDir.exists()) downloadsDir.mkdirs()
                    val destFile = File(downloadsDir, cleanFileName)
                    FileOutputStream(destFile).use {
                        it.write(bytes)
                        it.flush()
                    }
                    val result = Arguments.createMap().apply {
                        putString("uri", Uri.fromFile(destFile).toString())
                        putString("path", destFile.absolutePath)
                        putString("name", cleanFileName)
                        putBoolean("success", true)
                    }
                    promise.resolve(result)
                }
            } catch (e: Exception) {
                promise.reject("SAVE_PDF_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun openPdf(uriOrPath: String, title: String?, promise: Promise) {
        try {
            val activity = reactContext.currentActivity ?: throw Exception("Activity not available")
            val targetUri: Uri = if (uriOrPath.startsWith("content://")) {
                Uri.parse(uriOrPath)
            } else {
                val decodedPath = if (uriOrPath.startsWith("file://")) {
                    Uri.parse(uriOrPath).path ?: uriOrPath.replace("file://", "")
                } else {
                    uriOrPath
                }
                val file = File(decodedPath)
                if (!file.exists()) throw Exception("File does not exist")
                FileProvider.getUriForFile(activity, "${activity.packageName}.provider", file)
            }
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(targetUri, "application/pdf")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            val chooser = Intent.createChooser(intent, title ?: "Open PDF Document").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(chooser)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("OPEN_PDF_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {
        listenerCount += 1
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        listenerCount = maxOf(0, listenerCount - count)
    }
}
