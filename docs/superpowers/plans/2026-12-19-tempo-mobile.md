# TEMPO Mobile Implementation Plan

**Goal** — A coach creates a dated multi-session program, shares a one-time invitation, and receives a nutrition report after a new client accepts it.

**Architecture** — One Compose Multiplatform app with role-specific screens on Android and iOS. Use the existing pilot API and its server-checked role permissions. The server stores the initial program with the invitation and assigns it atomically during enrollment.

**Acceptance**

- [x] Coach selects dates and exercises, saves the program with an invitation, and can share it.
- [x] Client accepts the invitation, sees the exact program, and sends a report. A coach can open the report and reply.
- [x] A failed enrollment leaves the invitation usable. A consumed invitation cannot be used again. The client cannot edit a coach program or inspect another account.
- [x] Build Android and verify the invitation and report in the emulator.
- [x] Compile the Kotlin sources for iPhone and iOS Simulator.
- [ ] Link the framework and run the iOS app in Simulator. This requires full Xcode.

**Execution**

- Extend `pilot/program.cjs`, `pilot/accounts.cjs`, and the account enrollment transaction to validate and install an optional initial program. Test the real HTTP flow in `pilot/mobile.test.cjs`.
- Add `mobile/app` for the shared typed API, invitation handling, and coach/client screens. Keep credentials and session cookies in memory. Guard the localhost pilot builds and use a fixed server origin.
- Add the iOS host and Android entry point, then verify using a throwaway SQLite database and document what each device test covered.

The first iteration uses the existing local password-based pilot and online synchronization. Production login, background jobs and fully offline synchronization are later work.
