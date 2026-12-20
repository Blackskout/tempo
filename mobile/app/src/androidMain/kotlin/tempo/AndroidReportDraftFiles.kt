package tempo

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.FileNotFoundException

internal class AndroidReportDraftFiles(context: Context) {
    private val directory = File(context.noBackupFilesDir, "report-drafts")

    fun names(): String? = if (directory.exists()) directory.list()?.joinToString("\n") else ""

    fun read(name: String): String? {
        val file = AtomicFile(File(directory, name))
        return try {
            file.readFully().decodeToString()
        } catch (e: FileNotFoundException) {
            if (file.baseFile.exists()) throw e
            null
        }
    }

    fun write(name: String, text: String?): Boolean {
        val file = AtomicFile(File(directory, name))
        if (text == null) {
            file.delete()
            return !file.baseFile.exists()
        }
        val bytes = text.encodeToByteArray()
        val stream = file.startWrite()
        try {
            stream.write(bytes)
            // Surface disk errors before AtomicFile commits the replacement.
            stream.fd.sync()
        } catch (e: Exception) {
            file.failWrite(stream)
            throw e
        }
        file.finishWrite(stream)
        return file.baseFile.length() == bytes.size.toLong()
    }
}
