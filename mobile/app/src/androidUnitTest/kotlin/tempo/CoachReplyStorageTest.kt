package tempo

import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class CoachReplyStorageTest {
    @Test
    fun reopeningKeepsEachReplySeparateAndConfirmationClearsOnlyItsFile() = runBlocking {
        val files = mutableMapOf<String, String>()
        fun reopen() = DraftStorage(files::get, { name, text ->
            if (text == null) files.remove(name) else files[name] = text
            true
        }, { files.keys.joinToString("\n") })

        val codec = CoachReplyDraftSnapshot.serializer()
        val origin = "https://tempo.example"
        val day = "2026-12-20"
        val client = Record(id = 9, name = "Клиент", sent = 100L, rev = 2)
        val current = coachReplyDraftFile(origin, 7, client.id, day)
        val otherDay = coachReplyDraftFile(origin, 7, client.id, "2026-12-19")
        reopen().save(current, codec, CoachReplyDraft().apply { edit("Сегодня", client) })
        reopen().save(otherDay, codec, CoachReplyDraft().apply { edit("Вчера", client) })

        val restored = CoachReplyDraft(reopen().load(current, codec))
        assertEquals("Сегодня", restored.text(client))
        assertNull(reopen().load(coachReplyDraftFile(origin, 8, client.id, day), codec))
        val request = assertNotNull(restored.submission(client))
        assertTrue(restored.confirmSaved(request, client.copy(rev = 3, reply = "Сегодня")))
        reopen().save(current, codec, restored)

        assertNull(reopen().load(current, codec))
        assertEquals("Вчера", reopen().load(otherDay, codec)?.text)
    }
}
