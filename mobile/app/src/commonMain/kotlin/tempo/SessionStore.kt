package tempo

internal interface SessionStore {
    suspend fun read(): String?
    suspend fun write(token: String?): Boolean
}
