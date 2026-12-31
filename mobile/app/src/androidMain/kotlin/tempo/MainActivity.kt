package tempo

import android.content.ContentResolver
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Base64
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.compose.setContent
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.lifecycle.lifecycleScope
import java.io.ByteArrayOutputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import ru.tempo.pilot.BuildConfig

class MainActivity : ComponentActivity() {
    private var incomingLink by mutableStateOf<IncomingLink?>(null)
    private var photo by mutableStateOf<PhotoImport?>(null)
    private var activePhotoRequest: Pair<Int, Int>? = null
    private val onePhoto = registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        receivePhotos(listOfNotNull(uri))
    }
    private val multiplePhotos = (2..MAX_REPORT_PHOTOS).associateWith { limit ->
        registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(limit), ::receivePhotos)
    }

    private fun openPhotos(id: Int, limit: Int) {
        activePhotoRequest = id to limit
        val request = PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
        if (limit == 1) onePhoto.launch(request) else multiplePhotos.getValue(limit).launch(request)
    }

    private fun receivePhotos(uris: List<Uri>) {
        val (id, limit) = activePhotoRequest ?: return
        activePhotoRequest = null
        lifecycleScope.launch {
            val photos = withContext(Dispatchers.IO) {
                uris.take(limit).map { uri -> runCatching { reportJpeg(contentResolver, uri) }.getOrNull() }
            }
            photo = PhotoImport(id, photos.filterNotNull(), photos.count { it == null })
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) incomingLink = intent?.dataString?.let(::IncomingLink)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        val origin = if (BuildConfig.TEMPO_SHOWCASE) showcaseOrigin else
            configuredOrigin(BuildConfig.TEMPO_HOST.takeIf(String::isNotEmpty)?.let { "https://$it" })
        val sessionStore = AndroidSessionStore(applicationContext, origin)
        val draftFiles = AndroidReportDraftFiles(applicationContext)
        val draftStorage = DraftStorage(draftFiles::read, draftFiles::write, draftFiles::names)
        setContent {
            TempoApp(origin, incomingLink, ::share, ::openPhotos, photo, { photo = null }, sessionStore, draftStorage)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        incomingLink = intent.dataString?.let(::IncomingLink)
    }

    private fun share(message: String) {
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, message)
        startActivity(Intent.createChooser(send, "Приглашение ТЕМП"))
    }
}

private fun reportJpeg(resolver: ContentResolver, uri: Uri): String? {
    val bitmap = if (Build.VERSION.SDK_INT >= 28) {
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
            val w = info.size.width
            val h = info.size.height
            val max = maxOf(w, h)
            if (max > 1550) decoder.setTargetSize((w * 1550L / max).toInt().coerceAtLeast(1), (h * 1550L / max).toInt().coerceAtLeast(1))
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        }
    } else {
        val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, size) }
        val decode = BitmapFactory.Options()
        val max = maxOf(size.outWidth, size.outHeight)
        while (max / decode.inSampleSize.coerceAtLeast(1) > 1550) {
            decode.inSampleSize = decode.inSampleSize.coerceAtLeast(1) * 2
        }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, decode) } ?: return null
    }
    return try {
        val bytes = ByteArrayOutputStream()
        listOf(85, 68, 51, 35).firstNotNullOfOrNull { quality ->
            bytes.reset()
            if (bitmap.compress(Bitmap.CompressFormat.JPEG, quality, bytes) && bytes.size() <= 600_000) {
                "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
            } else null
        }
    } finally { bitmap.recycle() }
}

internal actual fun photoBitmap(bytes: ByteArray): ImageBitmap? =
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
