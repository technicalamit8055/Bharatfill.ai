package ai.bharatfill.shareintake

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException
import java.util.UUID

/**
 * "Share → Bharatfill": files another app sends with ACTION_SEND / ACTION_SEND_MULTIPLE (the
 * filters are in this module's AndroidManifest.xml). Each accepted file is copied into the app's
 * cache under a random name, where Upload (`app/import.tsx`) takes it like a file-picker copy and
 * deletes it once sealed into the vault or discarded.
 *
 * What is refused, before a byte is copied:
 * - anything but a `content://` URI, so a `file://` path cannot point the copy at this app's own
 *   private files (the vault) and pass them off as a share;
 * - a URI served by this app's own content providers, for the same reason;
 * - types other than PDF, JPEG and PNG, files over the size cap, and files past the count cap.
 *
 * A share is taken once: `take` forgets it, so a JS reload or a second listener cannot import it
 * twice. The file's display name is returned only so Upload can tell an e-Aadhaar by its name;
 * nothing about a file is logged, and error messages are fixed text.
 */
class ShareIntakeModule : Module() {
  /** A share that arrived while the app was running (`singleTask`: onNewIntent), not yet taken. */
  private var pending: Intent? = null

  override fun definition() = ModuleDefinition {
    Name("BharatfillShareIntake")

    Events(EVENT_SHARE)

    OnNewIntent { intent ->
      if (isShare(intent)) {
        pending = intent
        sendEvent(EVENT_SHARE, emptyMap<String, Any?>())
      }
    }

    /** Whether a share is waiting to be taken. */
    Function("hasPending") { currentShare() != null }

    /** Copies the waiting share's files into the cache and forgets the share. */
    AsyncFunction("take") { maxFiles: Int, maxBytes: Double ->
      val context = appContext.reactContext ?: throw CodedException(ERR_READ, READ_FAILED, null)
      val intent = currentShare()
      forget()
      if (intent == null) emptyResult() else copyAll(context, intent, maxFiles, maxBytes.toLong())
    }

    /** Drops the waiting share without copying anything (the citizen kept a scan in progress). */
    Function("discard") { forget() }
  }

  private fun currentShare(): Intent? {
    pending?.let { return it }
    val launch = appContext.currentActivity?.intent ?: return null
    return if (isShare(launch)) launch else null
  }

  private fun forget() {
    pending = null
    // Clearing the activity's own intent is what marks a launch share as taken; a share that
    // recreates the activity brings a fresh intent and is seen again.
    appContext.currentActivity?.let { activity ->
      if (isShare(activity.intent)) activity.intent = Intent(Intent.ACTION_MAIN)
    }
  }

  private fun copyAll(context: Context, intent: Intent, maxFiles: Int, maxBytes: Long): Map<String, Any> {
    val uris = sharedUris(intent)
    val folder = File(context.cacheDir, FOLDER).apply { mkdirs() }
    val files = mutableListOf<Map<String, Any?>>()
    var unsupported = 0
    var tooLarge = 0
    var unreadable = 0
    var overLimit = 0
    val limit = maxFiles.coerceIn(1, MAX_FILES)
    val byteCap = maxBytes.coerceIn(1L, MAX_BYTES)

    for (uri in uris) {
      if (files.size >= limit) {
        overLimit += 1
        continue
      }
      if (!isForeignContent(context, uri)) {
        unsupported += 1
        continue
      }
      val name = displayName(context.contentResolver, uri)
      val mimeType = acceptedType(context.contentResolver.getType(uri) ?: intent.type, name)
      if (mimeType == null) {
        unsupported += 1
        continue
      }
      val target = File(folder, "${UUID.randomUUID()}.${EXTENSIONS.getValue(mimeType)}")
      when (copy(context.contentResolver, uri, target, byteCap)) {
        Copy.DONE ->
          files +=
            mapOf("uri" to Uri.fromFile(target).toString(), "mimeType" to mimeType, "name" to name)
        Copy.TOO_LARGE -> tooLarge += 1
        Copy.FAILED -> unreadable += 1
      }
    }
    return mapOf(
      "files" to files,
      "skipped" to
        mapOf(
          "unsupported" to unsupported,
          "tooLarge" to tooLarge,
          "unreadable" to unreadable,
          "overLimit" to overLimit,
        ),
    )
  }

  private fun emptyResult(): Map<String, Any> =
    mapOf(
      "files" to emptyList<Any>(),
      "skipped" to mapOf("unsupported" to 0, "tooLarge" to 0, "unreadable" to 0, "overLimit" to 0),
    )

  @Suppress("DEPRECATION")
  private fun sharedUris(intent: Intent): List<Uri> {
    val found = LinkedHashSet<Uri>()
    when (intent.action) {
      Intent.ACTION_SEND -> {
        val uri =
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
          } else {
            intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri
          }
        uri?.let { found += it }
      }
      Intent.ACTION_SEND_MULTIPLE -> {
        val list =
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
          } else {
            intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
          }
        list?.let { found += it }
      }
    }
    // Some apps put the files only in ClipData, which is also what carries the read grant.
    intent.clipData?.let { clip ->
      for (index in 0 until clip.itemCount) clip.getItemAt(index).uri?.let { found += it }
    }
    return found.toList()
  }

  /** A `content://` URI served by another app: never a path, never this app's own provider. */
  private fun isForeignContent(context: Context, uri: Uri): Boolean {
    if (uri.scheme != ContentResolver.SCHEME_CONTENT) return false
    val authority = uri.authority ?: return false
    val provider =
      try {
        context.packageManager.resolveContentProvider(authority, 0)
      } catch (_: RuntimeException) {
        null
      }
    return provider?.packageName != context.packageName
  }

  private fun displayName(resolver: ContentResolver, uri: Uri): String? =
    try {
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst() && !cursor.isNull(0)) cursor.getString(0)?.take(MAX_NAME) else null
      }
    } catch (_: RuntimeException) {
      null
    }

  /** The file's type when Upload can read it, by its reported type or else its name. */
  private fun acceptedType(reported: String?, name: String?): String? {
    val type = reported?.lowercase()?.trim()
    if (type == "image/jpg") return "image/jpeg"
    if (type != null && type in EXTENSIONS) return type
    if (type != null && type != "application/octet-stream" && !type.endsWith("/*")) return null
    val extension = name?.substringAfterLast('.', "")?.lowercase() ?: return null
    return BY_EXTENSION[extension]
  }

  private enum class Copy { DONE, TOO_LARGE, FAILED }

  private fun copy(resolver: ContentResolver, uri: Uri, target: File, maxBytes: Long): Copy {
    var outcome = Copy.FAILED
    try {
      val input = resolver.openInputStream(uri) ?: return Copy.FAILED
      input.use { source ->
        target.outputStream().use { sink ->
          val buffer = ByteArray(BUFFER)
          var total = 0L
          while (true) {
            val read = source.read(buffer)
            if (read < 0) break
            total += read
            if (total > maxBytes) {
              outcome = Copy.TOO_LARGE
              return@use
            }
            sink.write(buffer, 0, read)
          }
          outcome = if (total > 0) Copy.DONE else Copy.FAILED
        }
      }
    } catch (_: IOException) {
      outcome = Copy.FAILED
    } catch (_: SecurityException) {
      outcome = Copy.FAILED
    } catch (_: RuntimeException) {
      outcome = Copy.FAILED
    }
    if (outcome != Copy.DONE) target.delete()
    return outcome
  }

  private fun isShare(intent: Intent?): Boolean =
    intent?.action == Intent.ACTION_SEND || intent?.action == Intent.ACTION_SEND_MULTIPLE

  private companion object {
    const val EVENT_SHARE = "onShare"
    const val FOLDER = "share-intake"
    const val ERR_READ = "ERR_SHARE_READ"
    const val READ_FAILED = "The shared files could not be read."
    /** Hard ceilings, whatever JS asks for. */
    const val MAX_FILES = 24
    const val MAX_BYTES = 50L * 1024 * 1024
    const val MAX_NAME = 255
    const val BUFFER = 64 * 1024
    val EXTENSIONS = mapOf("application/pdf" to "pdf", "image/jpeg" to "jpg", "image/png" to "png")
    val BY_EXTENSION =
      mapOf("pdf" to "application/pdf", "jpg" to "image/jpeg", "jpeg" to "image/jpeg", "png" to "image/png")
  }
}
