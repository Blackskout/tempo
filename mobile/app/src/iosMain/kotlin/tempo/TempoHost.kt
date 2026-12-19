package tempo

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.toComposeImageBitmap
import androidx.compose.ui.window.ComposeUIViewController
import org.jetbrains.skia.Image
import platform.UIKit.UIActivityViewController
import platform.UIKit.UIViewController

class TempoHost(readSession: (String) -> String?, writeSession: (String, String?) -> Boolean) {
    private var invitation by mutableStateOf<String?>(null)
    private var photo by mutableStateOf<PhotoImport?>(null)
    private var requestPhoto: (() -> Unit)? = null
    private val sessionStore = object : SessionStore {
        override suspend fun read(): String? = readSession(pilotOrigin)
        override suspend fun write(token: String?): Boolean = writeSession(pilotOrigin, token)
    }
    val controller: UIViewController = ComposeUIViewController {
        TempoApp(invitation, ::share, { requestPhoto?.invoke() }, photo, { photo = null }, sessionStore)
    }

    fun openInvite(url: String) {
        invitation = url
    }

    fun setPhotoPicker(open: () -> Unit) {
        requestPhoto = open
    }

    fun deliverPhoto(jpeg: String?) {
        photo = if (jpeg == null) PhotoImport(error = "Не удалось прочитать снимок.") else PhotoImport(jpeg = jpeg)
    }

    private fun share(message: String) {
        val sheet = UIActivityViewController(listOf(message), null)
        controller.presentViewController(sheet, animated = true, completion = null)
    }
}

internal actual fun photoBitmap(bytes: ByteArray): ImageBitmap? =
    Image.makeFromEncoded(bytes).toComposeImageBitmap()
