package tempo

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class InviteCodeTest {
    @Test
    fun acceptsRawCodeAndKnownLinks() {
        val token = "a".repeat(64)
        assertEquals(token, inviteCode(" $token "))
        assertEquals(token, inviteCode("tempo://invite/$token"))
        assertEquals(token, inviteCode("$pilotOrigin/#$token"))
    }

    @Test
    fun rejectsForeignHostsAndUnexpectedLinkParts() {
        val token = "b".repeat(64)
        assertNull(inviteCode("https://example.org/#$token"))
        assertNull(inviteCode("tempo://invite/$token?extra=value"))
        assertNull(inviteCode("tempo://invite/${token.dropLast(1)}"))
    }
}
