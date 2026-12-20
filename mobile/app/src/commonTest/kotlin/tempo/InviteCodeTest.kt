package tempo

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class InviteCodeTest {
    @Test
    fun acceptsRawCodeAndKnownLinks() {
        val token = "a".repeat(64)
        assertEquals(token, inviteCode(" $token "))
        assertEquals(token, inviteCode("tempo://invite/$token"))
        assertEquals(token, inviteCode("tempo://invite/?origin=$pilotOrigin#$token"))
        assertEquals(token, inviteCode("$pilotOrigin/#$token"))
    }

    @Test
    fun rejectsForeignHostsAndUnexpectedLinkParts() {
        val token = "b".repeat(64)
        assertNull(inviteCode("https://example.org/#$token"))
        assertNull(inviteCode("tempo://invite/$token?extra=value"))
        assertNull(inviteCode("tempo://invite/${token.dropLast(1)}"))
    }

    @Test
    fun acceptsPublicInvitationOnlyForTheConfiguredServer() {
        val origin = configuredOrigin("https://tempo.example")
        val token = "c".repeat(64)
        assertEquals(token, inviteCode("$origin/join#$token", origin))
        assertEquals(token, inviteCode("tempo://invite/?origin=$origin#$token", origin))
        assertNull(inviteCode("https://tempo.example.invalid/join#$token", origin))
        assertNull(inviteCode("tempo://invite/?origin=https://tempo.example.invalid#$token", origin))
        assertNull(inviteCode("tempo://invite/?origin=$origin&extra=value#$token", origin))
        assertNull(inviteCode("tempo://invite/?origin=$origin#$token/", origin))
        assertNull(inviteCode("tempo://invite/$token", origin))
        assertEquals(pilotOrigin, configuredOrigin("http://tempo.example"))
    }

    @Test
    fun opensBrowserOnlyForTheExactServerAndEntryPath() {
        val origin = "https://tempo.example"
        val path = "/entry/mobile/open/" + "d".repeat(64)
        assertTrue(browserLaunchUrl(origin + path, origin))
        assertFalse(browserLaunchUrl(origin + path + "?return=other", origin))
        assertFalse(browserLaunchUrl("https://tempo.example.invalid" + path, origin))
        assertFalse(browserLaunchUrl(entryReturnUrl, origin))
    }

    @Test
    fun keepsShowcaseOnItsOwnLoopbackOrigin() {
        assertEquals("http://127.0.0.1:18458", configuredOrigin("http://127.0.0.1:18458"))
        assertEquals(pilotOrigin, configuredOrigin("http://127.0.0.1:18459"))
        assertEquals(pilotOrigin, configuredOrigin("http://tempo.example:18458"))
        assertEquals("tempo_roles", sessionCookieFor(showcaseOrigin))
        assertEquals("tempo", sessionCookieFor(pilotOrigin))
        assertEquals("tempo", sessionCookieFor("https://tempo.example"))
    }
}
