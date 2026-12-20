package tempo

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal class AndroidSessionStore(context: Context, private val origin: String) : SessionStore {
    private val preferences = context.getSharedPreferences("tempo_sessions", Context.MODE_PRIVATE)

    override suspend fun read(): String? = withContext(Dispatchers.IO) {
        runCatching {
            val saved = preferences.getString(origin, null) ?: return@runCatching null
            val sealed = Base64.decode(saved, Base64.NO_WRAP)
            if (sealed.size <= ivSize) return@runCatching null
            val key = keyStore().getKey(keyAlias, null) as? SecretKey ?: return@runCatching null
            val cipher = Cipher.getInstance(transformation)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, sealed, 0, ivSize))
            cipher.updateAAD(origin.encodeToByteArray())
            cipher.doFinal(sealed, ivSize, sealed.size - ivSize).decodeToString()
        }.getOrNull()
    }

    override suspend fun write(token: String?): Boolean = withContext(Dispatchers.IO) {
        runCatching {
            if (token == null) {
                if (!preferences.edit().remove(origin).commit()) {
                    // If the file cannot be updated, invalidate the old ciphertext.
                    keyStore().deleteEntry(keyAlias)
                }
                return@runCatching true
            }
            val cipher = Cipher.getInstance(transformation)
            cipher.init(Cipher.ENCRYPT_MODE, encryptionKey())
            check(cipher.iv.size == ivSize)
            cipher.updateAAD(origin.encodeToByteArray())
            val sealed = cipher.iv + cipher.doFinal(token.encodeToByteArray())
            preferences.edit().putString(origin, Base64.encodeToString(sealed, Base64.NO_WRAP)).commit()
        }.getOrDefault(false)
    }

    private fun encryptionKey(): SecretKey {
        val saved = keyStore().getKey(keyAlias, null) as? SecretKey
        if (saved != null) return saved
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, provider).apply {
            init(KeyGenParameterSpec.Builder(keyAlias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build())
        }.generateKey()
    }

    private fun keyStore(): KeyStore = KeyStore.getInstance(provider).apply { load(null) }

    private companion object {
        const val provider = "AndroidKeyStore"
        const val keyAlias = "tempo.session.v1"
        const val transformation = "AES/GCM/NoPadding"
        const val ivSize = 12
    }
}
