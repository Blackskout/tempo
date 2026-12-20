# TEMPO Mobile Implementation Plan

**Goal** — A coach creates a dated multi-session program, shares a one-time invitation, and receives a nutrition report after a new client accepts it.

**Architecture** — One Compose Multiplatform app with role-specific screens on Android and iOS. Use the existing pilot API and its server-checked role permissions. The server stores the initial program with the invitation and assigns it atomically during enrollment.

**Acceptance**

- [x] Coach selects dates and exercises, saves the program with an invitation, and can share it.
- [x] Client accepts the invitation, sees the exact program, and sends a report. A coach can open the report and reply.
- [x] A failed enrollment leaves the invitation usable. A consumed invitation cannot be used again. The client cannot edit a coach program or inspect another account.
- [x] Build Android and verify the invitation and report in the emulator.
- [x] Compile the Kotlin sources for iPhone and iOS Simulator.
- [x] Link the framework and run the iOS app in Simulator. Verified sign-in, session restoration after a cold launch, and sign-out.

**Execution**

- Extend `pilot/program.cjs`, `pilot/accounts.cjs`, and the account enrollment transaction to validate and install an optional initial program. Test the real HTTP flow in `pilot/mobile.test.cjs`.
- Add `mobile/app` for the shared typed API, invitation handling, and coach/client screens. Scope stored sessions to the local pilot origin. Android and iOS now restore the server session from protected storage.
- Add the iOS host and Android entry point, then verify using a throwaway SQLite database and document what each device test covered.

The first iteration uses the existing local password-based pilot and online synchronization. Production login, background jobs and fully offline synchronization are later work.

## Укрепление мобильной основы перед пилотом

ТЕМП остаётся одним приложением KMP с кабинетами тренера и клиента на Android и iOS. На Android уже пройден маршрут от приглашения до ответа на отчёт с двумя снимками. На симуляторе iPhone подтверждены вход, повторный запуск и выход. Полный сценарий iOS и проверка на реальном iPhone остаются открытыми.

| Приоритет | Что проверяем | Критерий готовности |
| --- | --- | --- |
| 1. Основной сценарий | Приглашение, программа, отчёт с двумя снимками, очередь и ответ | Обе роли проходят весь маршрут на каждой платформе. После перезапуска клиент видит отправленный отчёт и ответ. |
| 2. Сохранность ввода | Закрытие приложения, обрыв сети во время отправки, повтор, конфликт двух правок | Незавершённый ввод восстанавливается после закрытия. Повтор после сбоя даёт один видимый результат. Чужая правка сохраняется, а пользователь видит конфликт. |
| 3. Готовность к внешнему пилоту | Обычная установка, вход и восстановление доступа, работа вне домашней сети | Тренер и клиент устанавливают сборку и проходят основной сценарий через HTTPS без Mac и ADB. Права проверены между разными парами тренер–клиент. |

Два первых этапа можно проверить на локальном стенде. Внешнее размещение и способ входа для пилота требуют отдельного решения после этих проверок.

Для существенных изменений ТЕМПа применяем Superpowers. Сначала сверяем сценарий с текущим кодом, сравниваем варианты и фиксируем критерии приёмки. Затем оформляем согласованный дизайн и план небольших изменений, проверяем обычный путь и сбои на обеих платформах и обновляем отчёт готовности. Для небольшого исправления достаточно воспроизвести дефект, проверить исправление и кратко записать результат.
