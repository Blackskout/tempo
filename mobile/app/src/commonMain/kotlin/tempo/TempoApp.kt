package tempo

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.pullToRefresh
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val nutrientLabels = listOf("Калории, ккал", "Белки, г", "Жиры, г", "Углеводы, г")

@Composable
internal fun TempoApp(
    serverOrigin: String,
    incomingLink: IncomingLink?,
    share: (String) -> Unit,
    pickPhoto: (Int, Int) -> Unit,
    photo: PhotoImport?,
    photoConsumed: () -> Unit,
    sessionStore: SessionStore,
    persistentDrafts: DraftStorage,
) {
    val showcase = serverOrigin == showcaseOrigin
    val draftStorage = if (showcase) remember { DraftStorage.inMemory() } else persistentDrafts
    var api by remember { mutableStateOf(TempoApi(serverOrigin)) }
    val activeApi = api
    DisposableEffect(activeApi) { onDispose { activeApi.close() } }
    val scope = rememberCoroutineScope()
    val browser = LocalUriHandler.current
    var state by remember { mutableStateOf<State?>(null) }
    var pastReport by remember { mutableStateOf<State?>(null) }
    var program by remember { mutableStateOf<Program?>(null) }
    var busy by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var cabinetVisible by remember { mutableStateOf(false) }
    var refreshPending by remember { mutableStateOf(false) }
    var restoring by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var refreshError by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var login by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var joining by remember { mutableStateOf(false) }
    var entryMode by remember { mutableStateOf<EntryMode?>(null) }
    var entryRetry by remember { mutableStateOf(0) }
    var pendingEntry by remember { mutableStateOf<BrowserEntry?>(null) }
    var rememberEntry by remember { mutableStateOf(false) }
    var confirmedInvite by remember { mutableStateOf<InvitePreview?>(null) }
    var processedLink by remember { mutableStateOf<IncomingLink?>(null) }
    var selected by remember { mutableStateOf<Long?>(null) }
    var coachList by remember { mutableStateOf<State?>(null) }
    var queuedReport by remember { mutableStateOf<State?>(null) }
    var coachHistoryOrigin by remember { mutableStateOf<State?>(null) }
    var authoring by remember { mutableStateOf(false) }
    var invite by remember { mutableStateOf<Invite?>(null) }
    var tab by remember { mutableStateOf(TempoTab.Program) }

    var photoTarget by remember { mutableStateOf<ReportPhotoTarget?>(null) }
    var nextPhotoRequest by remember { mutableStateOf(0) }
    var exerciseMark by remember { mutableStateOf<ExerciseMark?>(null) }
    var markingExercise by remember { mutableStateOf(false) }
    var exerciseError by remember { mutableStateOf<String?>(null) }
    var exerciseWarning by remember { mutableStateOf<String?>(null) }

    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> {
                    cabinetVisible = true
                    if (state != null) refreshPending = true
                }
                Lifecycle.Event.ON_STOP -> cabinetVisible = false
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    fun clearSession() {
        api = TempoApi(serverOrigin)
        state = null
        pastReport = null
        program = null
        selected = null
        coachList = null
        queuedReport = null
        coachHistoryOrigin = null
        authoring = false
        invite = null
        photoTarget = null
        exerciseMark = null
        markingExercise = false
        exerciseError = null
        exerciseWarning = null
        refreshPending = false
        refreshError = null
        photoConsumed()
        login = ""
        password = ""
        passwordVisible = false
        name = ""
        pendingEntry = null
        confirmedInvite = null
        restoring = false
    }

    suspend fun forgetSession() {
        if (!sessionStore.write(null)) {
            notice = "Не удалось удалить сохранённый вход на этом устройстве."
        }
    }

    fun run(automaticRefresh: Boolean = false, action: suspend () -> Unit) {
        if (busy) return
        busy = true
        if (!automaticRefresh) {
            error = null
            notice = null
            refreshError = null
        }
        scope.launch {
            try {
                action()
                if (automaticRefresh) refreshError = null
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiFailure) {
                if (e.code == "invite_unavailable") {
                    confirmedInvite = null
                    pendingEntry = null
                    code = ""
                }
                if (e.status == 401) {
                    error = e.message
                    forgetSession()
                    clearSession()
                } else if (automaticRefresh) refreshError = e.message
                else error = e.message
            } catch (_: Exception) {
                val message = "Не удалось связаться с сервером ТЕМП. Проверь подключение и повтори."
                if (automaticRefresh) refreshError = message else error = message
            } finally {
                busy = false
            }
        }
    }

    suspend fun refresh(day: String? = null) {
        val updated = api.state(day)
        if (updated.u.coach != null) program = api.program(updated.u.id)
        state = updated
    }

    fun pendingExerciseRequest(mark: ExerciseMark): Save? {
        val latest = checkNotNull(state)
        val request = mark.request(latest, program)
        if (request == null) {
            exerciseMark = null
            exerciseWarning = "Занятие изменилось. Проверь актуальные отметки."
            return null
        }
        if (mark.applied(latest)) {
            exerciseMark = null
            return null
        }
        return request
    }

    fun markExercise(mark: ExerciseMark, retry: Boolean) {
        run {
            exerciseMark = mark
            markingExercise = true
            exerciseError = null
            exerciseWarning = null
            try {
                if (retry) refresh()
                val request = pendingExerciseRequest(mark) ?: return@run
                val saved = try {
                    api.saveExerciseMarks(request)
                } catch (e: ApiFailure) {
                    if (e.status != 409) throw e
                    refresh()
                    if (pendingExerciseRequest(mark) != null) {
                        exerciseError = "Отметки обновились. Можно повторить."
                    }
                    return@run
                }
                val latest = checkNotNull(state)
                state = latest.copy(rows = latest.rows.map {
                    if (it.id == request.id) it.copy(rev = saved.rev, done = saved.done) else it
                })
                exerciseMark = null
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiFailure) {
                if (e.status == 401) throw e
                exerciseError = e.message
            } catch (_: Exception) {
                exerciseError = "Не удалось подтвердить отметку. Проверь связь и повтори."
            } finally {
                markingExercise = false
            }
        }
    }

    suspend fun enterCabinet() {
        refresh()
        tab = if (state?.u?.coach == null) TempoTab.Clients else TempoTab.Program
        restoring = false
    }

    suspend fun storeAndEnter(session: String) {
        password = ""
        passwordVisible = false
        joining = false
        code = ""
        confirmedInvite = null
        restoring = true
        if (!sessionStore.write(session)) {
            notice = "Вход не удалось сохранить на устройстве. После закрытия потребуется войти снова."
        }
        enterCabinet()
    }

    fun finishBrowserEntry() {
        val attempt = pendingEntry ?: return
        run {
            val session = try {
                api.finishEntry(attempt.key)
            } catch (e: ApiFailure) {
                if (e.status == 409 || e.status == 410) pendingEntry = null
                throw e
            }
            if (session == null) {
                notice = "Заверши вход в браузере, затем вернись в ТЕМП."
            } else {
                pendingEntry = null
                storeAndEnter(session)
            }
        }
    }

    fun closeDetail(keepNotice: Boolean = false) {
        coachList?.let { list -> state = list.restoreWithLatestQueue(checkNotNull(state)) }
        invite = null
        authoring = false
        selected = null
        coachList = null
        queuedReport = null
        coachHistoryOrigin = null
        program = null
        error = null
        if (!keepNotice) notice = null
    }

    suspend fun openQueuedReport(item: Pending, sameDay: State? = null): Boolean {
        val loaded = sameDay?.takeIf { it.d == item.day } ?: api.state(item.day)
        if (loaded.queue.none { it.id == item.id && it.day == item.day } ||
            loaded.rows.none { it.id == item.id && it.sent > 0 && it.reply.isBlank() }
        ) return false
        if (coachList == null) coachList = state
        state = loaded
        selected = item.id
        program = null
        return true
    }

    suspend fun finishReply(latest: State, answeredId: Long, advance: Boolean) {
        state = latest
        if (!advance) return
        val next = latest.nextReport(answeredId, latest.d)
        if (next != null && openQueuedReport(next, latest)) return
        closeDetail(keepNotice = true)
    }

    fun showClientReport(updated: State) {
        if (pastReport != null || updated.d != updated.today) pastReport = updated
        else state = updated
    }

    suspend fun sendReply(
        current: State,
        row: Record,
        submitted: CoachReplyDraftSnapshot,
        advance: Boolean,
        confirm: suspend (Record) -> Boolean,
    ) {
        val change = Save("reply", row.id, current.d, submitted.reportRevision, reply = submitted.text.trim())
        val refreshed = try {
            val savedRevision = api.save(change)
            val saved = row.copy(reply = change.reply, rev = savedRevision)
            state = current.copy(
                rows = current.rows.map { if (it.id == row.id) saved else it },
                queue = current.queue.filterNot { it.id == row.id && it.day == current.d },
            )
            if (!confirm(saved)) return
            null
        } catch (e: ApiFailure) {
            if (e.status != 409) throw e
            val latest = api.state(current.d)
            state = latest
            val saved = latest.rows.firstOrNull { it.id == row.id }
            if (saved == null || !submitted.matchesSavedReply(saved)) throw e
            if (!confirm(saved)) return
            latest
        }

        notice = "Ответ отправлен."
        finishReply(refreshed ?: api.state(current.d), row.id, advance)
    }

    LaunchedEffect(Unit) {
        run {
            val saved = sessionStore.read()?.takeIf(sessionTokenPattern::matches)
            if (saved == null) {
                restoring = false
            } else {
                api = TempoApi(serverOrigin, saved)
                enterCabinet()
            }
        }
    }

    LaunchedEffect(restoring, state?.u?.id, entryRetry) {
        if (!restoring && state == null && entryMode == null) {
            run { entryMode = api.entryMode() }
        }
    }

    LaunchedEffect(incomingLink, busy) {
        val link = incomingLink ?: return@LaunchedEffect
        if (busy || processedLink === link) return@LaunchedEffect
        processedLink = link
        val url = link.url
        if (url == entryReturnUrl) {
            finishBrowserEntry()
            return@LaunchedEffect
        }
        inviteCode(url, serverOrigin)?.let {
            joining = true
            passwordVisible = false
            code = it
            confirmedInvite = null
            pendingEntry = null
            error = null
            if (state != null) notice = "Приглашение открыто. Чтобы принять его, сначала выйди из текущего профиля."
        }
    }

    TempoTheme {
        Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            val current = state
            val coach = current?.u?.coach == null
            val detail = authoring || invite != null || selected != null
            val fromQueue = tab == TempoTab.Queue && queuedReport == null
            val reviewOpen = selected != null && (fromQueue || coachHistoryOrigin != null)
            val reportState = pastReport ?: current
            val reportRow = if (coach) null else reportState?.rows?.firstOrNull()
            val reportCodec = ReportDraftSnapshot.serializer()
            val draftFile = if (reportRow != null && reportState != null) {
                reportDraftFile(serverOrigin, reportState.u.id, reportState.d)
            } else null
            val reportLoad = rememberDraft(draftFile, draftStorage, reportCodec) {
                ReportDraft(checkNotNull(reportRow), it)
            }
            val draft = reportLoad.draft
            LaunchedEffect(photo, photoTarget, draftFile, draft) {
                val result = photo ?: return@LaunchedEffect
                val target = photoTarget
                if (target?.id == result.requestId) {
                    if (target.file == draftFile && draft == null) return@LaunchedEffect
                    photoTarget = null
                    if (target.file == draftFile) draft?.importPhotos(result)
                    else if (result.jpegs.isNotEmpty()) notice = "Дата отчёта изменилась. Выбери снимки ещё раз."
                }
                photoConsumed()
            }
            LaunchedEffect(reportRow, draft) {
                if (reportRow != null) draft?.refresh(reportRow)
            }
            var pastDays by remember(current?.u?.id) { mutableStateOf(emptyList<String>()) }
            var choosingReportDate by remember(current?.u?.id) { mutableStateOf(false) }
            var pastListError by remember(current?.u?.id) { mutableStateOf(false) }
            var listRetry by remember { mutableStateOf(0) }
            LaunchedEffect(current?.u?.id, current?.today, current?.since, tab, pastReport?.d,
                draft?.storedSnapshot != null, listRetry) {
                if (current == null || coach || tab != TempoTab.Report) return@LaunchedEffect
                try {
                    pastDays = draftStorage.pastReports(serverOrigin, current.u.id, current.since, current.today)
                    pastListError = false
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    pastListError = true
                }
            }
            val programCodec = ProgramDraftSnapshot.serializer()
            val programFile = if (current != null && coach && invite == null &&
                (authoring || (selected != null && program != null))) {
                programDraftFile(serverOrigin, current.u.id, selected)
            } else null
            val programLoad = rememberDraft(programFile, draftStorage, programCodec) {
                ProgramDraft(checkNotNull(current).today, program, it)
            }
            val programDraft = programLoad.draft
            LaunchedEffect(program, programDraft) {
                val latest = program
                if (latest != null && programDraft != null && programDraft.snapshot == null) programDraft.accept(latest)
            }
            suspend fun flushReportDraft() {
                if (draftFile != null && draft != null) draftStorage.save(draftFile, reportCodec, draft)
            }
            fun submitReport(report: State, row: Record, draft: ReportDraft) {
                if (!draft.validValues) {
                    draft.error = "Проверь значения КБЖУ."
                    return
                }
                draft.error = null
                val values = draft.values
                val note = draft.note.trim()
                val images = draft.photos
                run {
                    flushReportDraft()
                    if (draft.storageError) return@run
                    val change = Save("report", row.id, report.d, draft.revisionFor(row), values, note, images)
                    try {
                        val acknowledged = draft.submit(change, api::save, api::state, api::photo)
                        if (draft.conflict != null && acknowledged != null) {
                            showClientReport(acknowledged)
                            return@run
                        }
                        flushReportDraft()
                        val updated = acknowledged ?: api.state(report.d)
                        updated.rows.firstOrNull { it.id == row.id }?.let(draft::accept)
                        showClientReport(updated)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: ApiFailure) {
                        if (e.status == 401) throw e
                        draft.error = e.message
                    } catch (_: Exception) {
                        draft.error = if (draft.awaitingRefresh) {
                            "Не удалось обновить отчёт после отправки."
                        } else "Не удалось подтвердить отправку. Проверь связь и повтори."
                    }
                }
            }
            suspend fun flushProgramDraft() {
                if (programFile != null && programDraft != null) draftStorage.save(programFile, programCodec, programDraft)
            }
            val replyRow = if (coach && program == null && reviewOpen) {
                current?.rows?.firstOrNull { it.id == selected && it.sent > 0 }
            } else null
            val replyFile = if (current != null && replyRow != null) {
                coachReplyDraftFile(serverOrigin, current.u.id, replyRow.id, current.d)
            } else null
            val replyCodec = CoachReplyDraftSnapshot.serializer()
            val replyLoad = rememberDraft(replyFile, draftStorage, replyCodec, ::CoachReplyDraft)
            val replyDraft = replyLoad.draft
            var sendingReply by remember(replyFile) { mutableStateOf(false) }
            var replyError by remember(replyFile) { mutableStateOf<String?>(null) }
            suspend fun flushReplyDraft(): Boolean {
                if (replyFile != null && replyDraft != null) draftStorage.save(replyFile, replyCodec, replyDraft)
                return replyDraft?.storageError != true
            }
            fun submitReply(report: State, row: Record, draft: CoachReplyDraft, submitted: CoachReplyDraftSnapshot) {
                run {
                    if (!flushReplyDraft()) return@run
                    sendingReply = true
                    replyError = null
                    try {
                        sendReply(report, row, submitted, fromQueue) { saved ->
                            draft.confirmSaved(submitted, saved) && flushReplyDraft()
                        }
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: ApiFailure) {
                        if (e.status == 401) throw e
                        if (e.status != 409) replyError = e.message
                    } catch (_: Exception) {
                        replyError = if (draft.snapshot == null) {
                            "Ответ сохранён, но список не обновился. Потяни экран вниз."
                        } else "Не удалось подтвердить отправку. Проверь связь и повтори."
                    } finally {
                        sendingReply = false
                    }
                }
            }
            val clientCard = selected.takeIf { coach && !reviewOpen && program == null }
            var recentReports by remember(api, selected) { mutableStateOf<List<RecentReport>?>(null) }
            var recentError by remember(api, selected) { mutableStateOf(false) }
            var recentRetry by remember(api, selected) { mutableStateOf(0) }
            LaunchedEffect(api, clientCard, recentRetry) {
                if (clientCard != null) {
                    recentError = false
                    try {
                        recentReports = api.recentReports(clientCard)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (_: Exception) {
                        recentError = true
                    }
                }
            }

            val account = current?.u?.id
            val queueScroll = remember(account) { ScrollState(0) }
            val clientsScroll = remember(account) { ScrollState(0) }
            val cardScroll = remember(account, selected) { ScrollState(0) }
            val queueReportScroll = remember(account, selected, queuedReport?.d ?: current?.d) { ScrollState(0) }
            val detailScroll = remember(account, current?.d, selected, program != null, authoring, invite,
                joining, tab, pastReport?.d) { ScrollState(0) }
            val scroll = when {
                !coach || current == null -> detailScroll
                !detail -> if (tab == TempoTab.Queue) queueScroll else clientsScroll
                clientCard != null -> cardScroll
                fromQueue && reviewOpen -> queueReportScroll
                else -> detailScroll
            }
            val refreshAvailable = current != null && !authoring && invite == null
            suspend fun reloadCabinet() {
                val previous = state ?: return
                val client = selected
                flushReportDraft()
                if (!flushReplyDraft()) return
                refresh(previous.d.takeIf { client != null || draft?.storageError == true })
                pastReport?.let { pastReport = api.state(it.d) }
                if (client != null && program != null && state?.rows?.any { it.id == client } == true) {
                    val latest = api.program(client)
                    program = latest
                    if (programDraft?.awaitingRefresh == true) programDraft.accept(latest)
                }
                listRetry++
                recentRetry++
            }

            val backLabel = when {
                !coach && tab == TempoTab.Report && pastReport != null -> "К сегодняшнему отчёту"
                program != null && detail -> "К карточке клиента"
                coachHistoryOrigin != null -> "К карточке клиента"
                queuedReport != null -> "К открытому отчёту"
                detail && tab == TempoTab.Queue -> "К отчётам"
                detail -> "К клиентам"
                else -> null
            }
            fun goBack() {
                run {
                    if (backLabel == null) return@run
                    when {
                        !coach -> {
                            flushReportDraft()
                            if (draft?.storageError != true) {
                                if (pastReport?.today != current?.today) refreshPending = true
                                pastReport = null
                            }
                        }
                        program != null && detail -> {
                            flushProgramDraft()
                            if (programDraft?.storageError != true) program = null
                        }
                        coachHistoryOrigin != null -> {
                            if (flushReplyDraft()) {
                                state = checkNotNull(coachHistoryOrigin).restoreWithLatestQueue(checkNotNull(state))
                                coachHistoryOrigin = null
                            }
                        }
                        queuedReport != null -> {
                            state = checkNotNull(queuedReport).restoreWithLatestQueue(checkNotNull(state))
                            queuedReport = null
                        }
                        else -> {
                            flushProgramDraft()
                            if (programDraft?.storageError != true && flushReplyDraft()) closeDetail()
                            else if (programDraft?.storageError == true) {
                                notice = "Сначала повтори сохранение черновика программы."
                            }
                        }
                    }
                }
            }
            TempoBackHandler(backLabel != null, ::goBack)
            // Leave editors and open coach replies undisturbed. Reuse the pending refresh on return to the cabinet.
            val canAutoRefresh = cabinetVisible && refreshAvailable && !detail && !busy
            LaunchedEffect(refreshPending, canAutoRefresh) {
                if (refreshPending && canAutoRefresh) {
                    // A foreground event and opening Reports can arrive together.
                    delay(120)
                    if (refreshPending && !busy && cabinetVisible && state != null && !authoring && selected == null && invite == null) {
                        refreshPending = false
                        run(automaticRefresh = true) { reloadCabinet() }
                    }
                }
            }
            Column(
                Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).imePadding(),
            ) {
                if (current != null) {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (backLabel != null) {
                            TextButton(enabled = !busy, onClick = ::goBack) { Text("‹  $backLabel") }
                            TempoBrand()
                        } else {
                            TempoBrand()
                            TextButton(enabled = !busy, onClick = {
                                run {
                                    flushReportDraft()
                                    forgetSession()
                                    try { api.logout() } finally { clearSession() }
                                }
                            }) { Text("Выйти") }
                        }
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                }
                if (busy && !refreshing) LinearProgressIndicator(Modifier.fillMaxWidth())
                ScrollableScreen(
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    scroll = scroll,
                    refreshEnabled = refreshAvailable && !busy,
                    refreshing = refreshing,
                    onRefresh = {
                        if (current != null) {
                            run {
                                refreshPending = false
                                refreshing = true
                                try {
                                    reloadCabinet()
                                } finally {
                                    refreshing = false
                                }
                            }
                        }
                    },
                ) {
                    Column(
                        Modifier.widthIn(max = if (current == null) 420.dp else 590.dp).fillMaxWidth(),
                        verticalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        (error ?: refreshError)?.let { StatusMessage(it, error = true) }
                        notice?.let { StatusMessage(it) }
                        when {
                            current == null && restoring -> {
                                Spacer(Modifier.height(20.dp))
                                TempoBrand()
                                PageTitle("Восстанавливаем вход", null, prominent = true)
                                if (!busy && error != null) {
                                    PrimaryAction("Повторить", enabled = true) { run { enterCabinet() } }
                                    TextButton(onClick = {
                                        run {
                                            forgetSession()
                                            clearSession()
                                        }
                                    }) {
                                        Text("Войти заново")
                                    }
                                }
                            }
                            current == null && entryMode == null -> {
                                Spacer(Modifier.height(20.dp))
                                TempoBrand()
                                PageTitle("Подключаемся к ТЕМПу", null, prominent = true)
                                if (error != null) PrimaryAction("Повторить", !busy) { entryRetry++ }
                            }
                            current == null && showcase -> {
                                Spacer(Modifier.height(20.dp))
                                TempoBrand()
                                Spacer(Modifier.height(18.dp))
                                PageTitle("Учебный ТЕМП", "Программа и отчёты вымышленных клиентов", prominent = true)
                                if (entryMode?.demo == true) {
                                    PrimaryAction("Войти как тренер", !busy) {
                                        run { storeAndEnter(api.visitShowcase(ShowcaseRole.Coach)) }
                                    }
                                    OutlinedButton(
                                        modifier = Modifier.fillMaxWidth(),
                                        enabled = !busy,
                                        onClick = { run { storeAndEnter(api.visitShowcase(ShowcaseRole.Client)) } },
                                    ) { Text("Войти как клиент") }
                                } else {
                                    StatusMessage("По этому адресу нет учебного стенда.", error = true)
                                    PrimaryAction("Проверить ещё раз", !busy) { entryMode = null; entryRetry++ }
                                }
                            }
                            current == null && entryMode?.yandexOnly == true -> {
                                Spacer(Modifier.height(20.dp))
                                TempoBrand()
                                Spacer(Modifier.height(18.dp))
                                PageTitle(if (joining) "Вход по приглашению" else "Войти в ТЕМП", null, prominent = true)
                                val attempt = pendingEntry
                                val coachPreview = confirmedInvite
                                when {
                                    entryMode?.mobile != true ->
                                        StatusMessage("На этом сервере мобильный вход ещё не подключён.", error = true)
                                    attempt != null -> {
                                        MutedText("Подтверди вход в браузере и вернись в приложение.")
                                        PrimaryAction("Проверить вход", !busy, ::finishBrowserEntry)
                                        TextButton(enabled = !busy, onClick = {
                                            pendingEntry = null
                                            error = null
                                            notice = null
                                        }) { Text("Начать вход заново") }
                                    }
                                    joining && coachPreview == null -> {
                                        Field("Код или ссылка приглашения", code, !busy) { code = it }
                                        PrimaryAction("Проверить приглашение", !busy && code.isNotBlank()) {
                                            val value = inviteCode(code, serverOrigin)
                                            if (value == null) {
                                                error = "Вставь код или ссылку из приглашения."
                                            } else run { confirmedInvite = api.previewInvite(value) }
                                        }
                                    }
                                    else -> {
                                        if (joining && coachPreview != null) {
                                            Panel { Text("Тренер — ${coachPreview.coach}") }
                                            Field("Имя", name, !busy) { name = it }
                                        }
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Checkbox(rememberEntry, { rememberEntry = it }, enabled = !busy)
                                            Text("Личное устройство. Сохранить вход дольше.")
                                        }
                                        PrimaryAction(
                                            if (joining) "Принять и войти через Яндекс ID" else "Войти через Яндекс ID",
                                            !busy && (!joining || name.isNotBlank() && name.trim().length <= 36),
                                        ) {
                                            run {
                                                val value = if (joining) checkNotNull(inviteCode(code, serverOrigin)) else ""
                                                val started = api.startEntry(value, name.trim(), rememberEntry)
                                                pendingEntry = started
                                                try {
                                                    browser.openUri(started.url)
                                                } catch (_: IllegalArgumentException) {
                                                    pendingEntry = null
                                                    error = "Не удалось открыть браузер. Попробуй ещё раз."
                                                }
                                            }
                                        }
                                    }
                                }
                                if (attempt == null) {
                                    TextButton(modifier = Modifier.align(Alignment.CenterHorizontally),
                                        enabled = !busy, onClick = {
                                            joining = !joining
                                            confirmedInvite = null
                                            error = null
                                            notice = null
                                        }) {
                                        Text(if (joining) "У меня уже есть аккаунт" else "У меня есть приглашение")
                                    }
                                }
                            }
                            current == null -> {
                                Spacer(Modifier.height(20.dp))
                                TempoBrand()
                                Spacer(Modifier.height(18.dp))
                                PageTitle(
                                    if (joining) "Вход по приглашению" else "Войти в ТЕМП",
                                    if (joining) "Вставь код или ссылку, которую прислал тренер." else null,
                                    prominent = true,
                                )
                                if (joining) {
                                    Field("Код или ссылка приглашения", code, !busy) { code = it }
                                    Field("Имя", name, !busy) { name = it }
                                }
                                Field("Логин", login, !busy) { login = it }
                                OutlinedTextField(
                                    password, { password = it }, Modifier.fillMaxWidth(), enabled = !busy,
                                    label = { Text("Пароль") }, singleLine = true,
                                    visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                                    shape = RoundedCornerShape(12.dp),
                                    trailingIcon = {
                                        IconButton(onClick = { passwordVisible = !passwordVisible }, enabled = !busy) {
                                            PasswordVisibilityIcon(passwordVisible)
                                        }
                                    },
                                )
                                PrimaryAction(if (joining) "Принять приглашение" else "Войти",
                                    enabled = !busy && login.isNotBlank() && password.isNotBlank(), onClick = {
                                    val token = if (joining) inviteCode(code, serverOrigin) else ""
                                    if (token == null) {
                                        error = "Вставь код или ссылку из приглашения."
                                    } else run {
                                        storeAndEnter(api.authenticate(login.trim(), password, name, token))
                                    }
                                })
                                TextButton(modifier = Modifier.align(Alignment.CenterHorizontally),
                                    enabled = !busy, onClick = {
                                        joining = !joining
                                        passwordVisible = false
                                        error = null
                                    }) {
                                    Text(if (joining) "У меня уже есть аккаунт" else "У меня есть приглашение")
                                }
                            }
                            !coach && tab == TempoTab.Program -> {
                                PageTitle("Программа", "Кабинет клиента")
                                val pending = exerciseMark?.takeIf { it.request(current, program) != null }
                                val warning = exerciseWarning ?: if (exerciseMark != null && pending == null) {
                                    "Занятие изменилось. Проверь актуальные отметки."
                                } else null
                                warning?.let { StatusMessage(it) }
                                ClientProgram(
                                    program?.sessions.orEmpty(), current, busy, pending?.change?.i,
                                    markingExercise, exerciseError, retry = {
                                        pending?.let { markExercise(it, retry = true) }
                                    },
                                ) { index, done ->
                                    if (pending != null && pending.change.i == index && exerciseError != null) {
                                        markExercise(pending, retry = true)
                                    } else {
                                        ExerciseMark.forExercise(current, program, index, done)?.let {
                                            markExercise(it, retry = false)
                                        }
                                    }
                                }
                            }
                            !coach -> {
                                val report = checkNotNull(reportState)
                                PageTitle("Отчёт за день", formatDate(report.d))
                                fun openReportDay(day: String) {
                                    run {
                                        flushReportDraft()
                                        if (draft?.storageError != true) pastReport = api.state(day)
                                    }
                                }
                                if (choosingReportDate) {
                                    val first = programDate(current.since)
                                    val last = programDate(current.today)
                                    if (first != null && last != null && first < last) {
                                        val marked = current.pastReplies.mapNotNull { programDate(it.day) }.toSet()
                                        DatePickerDialog("Отчёт за какую дату?", first, last, last, marked,
                                            markerDescription = "есть ответ тренера", available = { it < last },
                                            dismiss = { choosingReportDate = false }) {
                                            choosingReportDate = false
                                            openReportDay(it.toString())
                                        }
                                    }
                                }
                                if (pastReport != null) {
                                    if (reportRow?.sent == 0L) MutedText("За этот день отчёт ещё не отправлен.")
                                } else {
                                    if (current.since < current.today) {
                                        OutlinedButton(modifier = Modifier.fillMaxWidth(), enabled = !busy,
                                            onClick = { choosingReportDate = true }) { Text("Выбрать прошлую дату") }
                                    }
                                    if (current.pastReplies.isNotEmpty()) {
                                        Panel {
                                            Heading("Недавние ответы тренера")
                                            current.pastReplies.forEach { reply ->
                                                TextButton(onClick = { openReportDay(reply.day) }, enabled = !busy) {
                                                    Text(formatDate(reply.day))
                                                }
                                            }
                                        }
                                    }
                                    pastDays.forEach { day ->
                                        OutlinedButton(modifier = Modifier.fillMaxWidth(), enabled = !busy, onClick = {
                                            openReportDay(day)
                                        }) { Text("Продолжить отчёт за ${formatDate(day)}") }
                                    }
                                    if (pastListError) {
                                        StatusMessage("Не удалось прочитать список черновиков.", error = true)
                                        TextButton(onClick = { listRetry++ }) { Text("Повторить") }
                                    }
                                }
                                if (reportRow == null || draftFile == null) {
                                    Panel { MutedText("Отчёт появится здесь, когда тренер назначит программу.") }
                                } else if (draft == null) {
                                    DraftLoading(reportLoad)
                                } else {
                                    ReportForm(
                                        reportRow, report.d, draft, busy, api,
                                        photoPending = photoTarget != null,
                                        pickPhoto = {
                                            val request = ++nextPhotoRequest
                                            photoTarget = ReportPhotoTarget(request, draftFile)
                                            pickPhoto(request, draft.photoSlots)
                                        },
                                        retryStorage = { scope.launch { flushReportDraft() } },
                                    )
                                }
                            }
                            invite != null -> {
                                val url = invite?.url.orEmpty()
                                val token = inviteCode(url, serverOrigin)
                                PageTitle("Приглашение готово", "Отправь его клиенту. Код одноразовый и действует до 30 минут.")
                                if (token != null) {
                                    Panel(highlighted = true) {
                                        MutedText("Код приглашения")
                                        SelectionContainer { Text(token, style = MaterialTheme.typography.titleMedium) }
                                    }
                                    PrimaryAction("Поделиться приглашением", true) {
                                        val link = if (url.startsWith("$serverOrigin/join#")) url else "tempo://invite/$token"
                                        share("ТЕМП — приглашение\n$link\nКод для ввода в ТЕМП:\n$token")
                                    }
                                }
                            }
                            authoring -> {
                                PageTitle("Новая программа", "Клиент получит занятия по приглашению.")
                                if (programDraft == null) DraftLoading(programLoad)
                                else ProgramForm(
                                    current.today, programDraft, busy, "Создать приглашение",
                                    retryStorage = { scope.launch { flushProgramDraft() } },
                                ) { lessons, _ ->
                                    run {
                                        val created = api.invite(lessons)
                                        programDraft.confirmSaved()
                                        flushProgramDraft()
                                        invite = created
                                        if (programDraft.storageError) notice = "Приглашение создано, но черновик остался на устройстве."
                                    }
                                }
                            }
                            selected != null -> {
                                val row = current.rows.firstOrNull { it.id == selected }
                                if (row != null) {
                                    PageTitle(row.name, if (reviewOpen) formatDate(current.d) else null)
                                    if (fromQueue && reviewOpen) {
                                        OutlinedButton(
                                            modifier = Modifier.fillMaxWidth(), enabled = !busy, onClick = {
                                                run { if (flushReplyDraft()) queuedReport = current }
                                            },
                                        ) { Text("Открыть карточку клиента") }
                                    }
                                    if (program == null && reviewOpen) {
                                        if (row.sent <= 0) Panel { MutedText("За этот день отчёта пока нет.") }
                                        else if (replyDraft == null) DraftLoading(replyLoad)
                                        else key(row.id, current.d) {
                                            ReviewForm(
                                                row, replyDraft, busy, api, fromQueue,
                                                retryStorage = { scope.launch { flushReplyDraft() } },
                                                review = {
                                                    run {
                                                        replyDraft.reviewed(row)
                                                        flushReplyDraft()
                                                    }
                                                },
                                                acknowledge = { submitted ->
                                                    run {
                                                        if (replyDraft.confirmSaved(submitted, row) && flushReplyDraft()) {
                                                            finishReply(current, row.id, fromQueue)
                                                        }
                                                    }
                                                },
                                            )
                                        }
                                    }
                                    if (clientCard != null) {
                                        OutlinedButton(modifier = Modifier.fillMaxWidth(), enabled = !busy, onClick = {
                                            run { program = api.program(row.id) }
                                        }) { Text("Открыть программу клиента") }
                                        Panel {
                                            Heading("Последние отчёты")
                                            when {
                                                recentError -> {
                                                    StatusMessage("Не удалось загрузить список отчётов.", error = true)
                                                    TextButton(onClick = { recentRetry++ }) { Text("Повторить") }
                                                }
                                                recentReports == null -> MutedText("Загружаем отчёты…")
                                                recentReports.orEmpty().isEmpty() -> MutedText("Отправленных отчётов пока нет.")
                                            }
                                            recentReports.orEmpty().forEach { summary ->
                                                ListEntry(
                                                    formatDate(summary.day),
                                                    if (summary.answered) "Ответ отправлен" else "Ждёт ответа",
                                                    !busy,
                                                ) {
                                                    run {
                                                        val loaded = api.state(summary.day)
                                                        if (loaded.rows.any { it.id == row.id && it.sent > 0 }) {
                                                            coachHistoryOrigin = current
                                                            state = loaded
                                                        } else {
                                                            notice = "Отчёт недоступен."
                                                            recentRetry++
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                    program?.let { currentProgram ->
                                        if (programDraft == null) DraftLoading(programLoad)
                                        else key(row.id) {
                                            ProgramForm(
                                                current.today, programDraft, busy, "Сохранить программу",
                                                server = currentProgram,
                                                retryStorage = { scope.launch { flushProgramDraft() } },
                                            ) { lessons, confirm ->
                                                run {
                                                    val stamp = checkNotNull(programDraft.baseStamp)
                                                    val latest = try {
                                                        api.updateProgram(row.id, lessons, stamp, confirm)
                                                        null
                                                    } catch (e: ApiFailure) {
                                                        if (e.status != 409) throw e
                                                        val updated = api.program(row.id)
                                                        program = updated
                                                        if (!updated.matchesSchedule(lessons)) throw e
                                                        updated
                                                    }
                                                    programDraft.confirmSaved()
                                                    flushProgramDraft()
                                                    notice = "Программа сохранена."
                                                    val saved = latest ?: api.program(row.id)
                                                    program = saved
                                                    programDraft.accept(saved)
                                                    refresh(current.d)
                                                }
                                            }
                                        }
                                    }
                                } else Text("Клиент недоступен. Вернись к списку.")
                            }
                            tab == TempoTab.Queue -> {
                                PageTitle("Отчёты", "На проверке · ${current.queue.size}")
                                if (current.queue.isEmpty()) Panel { MutedText("Новых отчётов пока нет.") }
                                current.queue.forEach { item ->
                                    val dayLabel = formatDate(item.day)
                                    val subtitle = if (item.corrected) "$dayLabel · Исправлен" else dayLabel
                                    ListEntry(item.name, subtitle, !busy) {
                                        run {
                                            if (!openQueuedReport(item)) {
                                                refresh()
                                                notice = "Этот отчёт уже снят с проверки."
                                            }
                                        }
                                    }
                                }
                            }
                            else -> {
                                PageTitle("Клиенты", "Кабинет тренера")
                                if (!showcase) {
                                    PrimaryAction("Программа для нового клиента", !busy) { authoring = true; error = null }
                                }
                                if (current.rows.isEmpty()) Panel { MutedText("Клиенты появятся после принятия приглашения.") }
                                current.rows.forEach { row ->
                                    ListEntry(row.name, null, !busy) {
                                        run {
                                            coachList = current
                                            program = null
                                            selected = row.id
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                if (!coach && tab == TempoTab.Report && reportState != null && reportRow != null && draft?.editing == true) {
                    ReportActions {
                        draft.error?.let { StatusMessage(it, error = true) }
                        PrimaryAction(
                            if (reportRow.sent > 0) "Отправить исправление" else "Отправить отчёт",
                            enabled = !busy && photoTarget == null && draft.canSend,
                        ) { submitReport(reportState, reportRow, draft) }
                    }
                }
                if (current != null && replyRow != null && replyDraft != null) {
                    key(replyRow.id, current.d) {
                        val focus = LocalFocusManager.current
                        val submission = replyDraft.submission(replyRow)
                        ReportActions {
                            Field(
                                "Ответ клиенту", replyDraft.text(replyRow), !busy, multiline = true,
                                modifier = Modifier.weight(1f, fill = false), maxLines = 4,
                            ) { replyDraft.edit(it, replyRow) }
                            replyError?.let { StatusMessage(it, error = true) }
                            if (sendingReply) MutedText("Сохраняем ответ…")
                            PrimaryAction(
                                if (fromQueue) "Ответить и перейти дальше" else "Отправить ответ",
                                enabled = !busy && submission != null,
                            ) {
                                focus.clearFocus()
                                submission?.let { submitReply(current, replyRow, replyDraft, it) }
                            }
                        }
                    }
                }
                if (current != null && !detail) {
                    TempoNavigation(coach, tab, current.queue.size) {
                        if (!busy && it != tab) {
                            tab = it
                            if (it == TempoTab.Report || it == TempoTab.Queue) refreshPending = true
                            error = null
                            notice = null
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ReportActions(content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        Column(
            Modifier.padding(horizontal = 20.dp, vertical = 8.dp).widthIn(max = 590.dp).fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            content = content,
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ScrollableScreen(
    modifier: Modifier,
    scroll: ScrollState,
    refreshEnabled: Boolean,
    refreshing: Boolean,
    onRefresh: () -> Unit,
    content: @Composable ColumnScope.() -> Unit,
) {
    val pullState = rememberPullToRefreshState()
    val refreshSemantics = if (refreshEnabled) Modifier.semantics {
        customActions = listOf(CustomAccessibilityAction("Обновить данные") { onRefresh(); true })
    } else Modifier
    Box(modifier.pullToRefresh(refreshing, pullState, enabled = refreshEnabled, onRefresh = onRefresh)) {
        Column(
            Modifier.fillMaxSize().then(refreshSemantics).verticalScroll(scroll)
                .padding(horizontal = 20.dp, vertical = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            content = content,
        )
        PullToRefreshDefaults.Indicator(
            state = pullState,
            isRefreshing = refreshing,
            modifier = Modifier.align(Alignment.TopCenter),
        )
    }
}

@Composable
private fun ListEntry(title: String, subtitle: String?, enabled: Boolean, open: () -> Unit) {
    val palette = MaterialTheme.colorScheme
    Surface(
        open, Modifier.fillMaxWidth(), enabled, shape = RoundedCornerShape(14.dp),
        color = palette.surfaceContainer, border = BorderStroke(1.dp, palette.outlineVariant),
    ) {
        Row(Modifier.heightIn(min = 60.dp).padding(horizontal = 16.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Heading(title)
                subtitle?.let { MutedText(it) }
            }
            Text("›", style = MaterialTheme.typography.titleLarge, color = palette.onSurfaceVariant)
        }
    }
}

@Composable
private fun ClientProgram(
    lessons: List<Lesson>,
    current: State,
    busy: Boolean,
    pendingIndex: Int?,
    sending: Boolean,
    error: String?,
    retry: () -> Unit,
    mark: (Int, Boolean) -> Unit,
) {
    if (lessons.isEmpty()) {
        Panel { MutedText("Тренер пока не назначил занятий.") }
        return
    }
    val row = current.rows.singleOrNull()
    lessons.sortedWith(compareBy<Lesson> { it.date != current.d }.thenBy { it.date }).forEach { lesson ->
        val today = lesson.date == current.d
        Panel(highlighted = today) {
            val label = formatDate(lesson.date)
            Text(if (today) "Сегодня · $label" else label,
                style = MaterialTheme.typography.labelLarge,
                color = if (today) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
            Heading(if (lesson.rest) "День отдыха" else lesson.title)
            if (today && row != null && lesson.ex.isNotEmpty()) {
                MutedText("Выполнено ${row.done.size} из ${lesson.ex.size}")
                LinearProgressIndicator(
                    progress = { row.done.size.toFloat().div(lesson.ex.size).coerceIn(0f, 1f) },
                    modifier = Modifier.fillMaxWidth(),
                )
                lesson.ex.forEachIndexed { index, exercise ->
                    val done = index in row.done
                    val available = !busy && lesson.title == row.title && lesson.ex == row.ex
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 48.dp)
                            .semantics { stateDescription = if (done) "Выполнено" else "Не выполнено" }
                            .toggleable(done, enabled = available, role = Role.Checkbox) { mark(index, it) },
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Checkbox(done, onCheckedChange = null, enabled = available)
                        Text(exercise, style = MaterialTheme.typography.bodyLarge)
                    }
                    if (pendingIndex == index) {
                        if (sending) MutedText("Сохраняем отметку…")
                        else if (error != null) {
                            StatusMessage(error, error = true)
                            TextButton(onClick = retry, enabled = !busy) { Text("Повторить") }
                        }
                    }
                }
            } else lesson.ex.forEach { Text(it, style = MaterialTheme.typography.bodyLarge) }
        }
    }
}

private val months = listOf("января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря")

internal fun formatDate(date: String): String {
    val parts = date.split('-')
    val month = parts.getOrNull(1)?.toIntOrNull()?.let { months.getOrNull(it - 1) } ?: return date
    val day = parts.getOrNull(2)?.toIntOrNull() ?: return date
    return "$day $month"
}

@Composable
private fun DraftLoading(load: DraftLoad<*>) {
    if (load.failed) {
        StatusMessage("Не удалось открыть черновик на устройстве.", error = true)
        OutlinedButton(onClick = load.retry) { Text("Повторить загрузку") }
    } else MutedText("Открываю черновик…")
}

private sealed interface ChooseProgramDate {
    data object Add : ChooseProgramDate
    data object RepeatWeek : ChooseProgramDate
    data class Move(val index: Int) : ChooseProgramDate
    data class Copy(val index: Int) : ChooseProgramDate
}

@Composable
private fun ProgramForm(
    today: String,
    draft: ProgramDraft,
    busy: Boolean,
    button: String,
    server: Program? = null,
    retryStorage: () -> Unit,
    save: (List<Lesson>, Boolean) -> Unit,
) {
    val editing = server != null
    val enabled = !busy && !draft.awaitingRefresh
    val conflict = server != null && draft.conflictsWith(server)
    val calendar = remember(today, server?.last) { ProgramCalendar(today, server?.last) }
    val started = server?.sessions.orEmpty().filter { it.done.isNotEmpty() }.map { it.date }.toSet()
    val missingStarted = server?.let(draft::missingStartedLessons).orEmpty()
    val overLimit = draft.lessons.size > programLessonLimit
    var confirm by remember(server?.stamp) { mutableStateOf(false) }
    var showingServer by remember(server?.stamp) { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var scheduleError by remember { mutableStateOf<String?>(null) }
    var picker by remember { mutableStateOf<ChooseProgramDate?>(null) }
    fun change(index: Int, update: (LessonDraft) -> LessonDraft) {
        draft.lessons = draft.lessons.mapIndexed { i, lesson -> if (i == index) update(lesson) else lesson }
        error = null
    }

    picker?.let { action ->
        val datedLessons = draft.lessons.mapNotNull { programDate(it.date) }.toSet()
        val source = when (action) {
            is ChooseProgramDate.Move -> programDate(draft.lessons[action.index].date)
            is ChooseProgramDate.Copy -> programDate(draft.lessons[action.index].date)
            ChooseProgramDate.RepeatWeek -> datedLessons.filter { it >= calendar.today }.minOrNull()
            ChooseProgramDate.Add -> null
        }
        val title = when (action) {
            ChooseProgramDate.Add -> "Дата занятия"
            ChooseProgramDate.RepeatWeek -> "Какую неделю повторить?"
            is ChooseProgramDate.Move -> "На какой день перенести?"
            is ChooseProgramDate.Copy -> "На какой день скопировать?"
        }
        DatePickerDialog(title, calendar.today, calendar.last, source, datedLessons,
            markerDescription = "есть занятие", available = { day ->
            when (action) {
                ChooseProgramDate.RepeatWeek -> datedLessons.any { weekStart(it) == weekStart(day) }
                is ChooseProgramDate.Move -> day == source || day !in datedLessons
                else -> day !in datedLessons
            }
        }, dismiss = { picker = null }) { day ->
            val date = day.toString()
            val result = when (action) {
                ChooseProgramDate.Add -> draft.scheduleLesson(null, date, calendar)
                ChooseProgramDate.RepeatWeek -> draft.copyWeek(date, calendar)
                is ChooseProgramDate.Move -> draft.scheduleLesson(action.index, date, calendar, started)
                is ChooseProgramDate.Copy -> draft.scheduleLesson(action.index, date, calendar, started, copy = true)
            }
            picker = null
            error = null
            scheduleError = when (result) {
                ScheduleResult.Applied -> null
                ScheduleResult.Occupied -> "На эти даты уже запланированы занятия. Черновик сохранён как был."
                ScheduleResult.OutsideWindow -> "Выбери даты с ${formatDate(today)} по ${formatDate(calendar.last.toString())}."
                ScheduleResult.LessonLimit -> "В программе помещается до $programLessonLimit занятий."
                ScheduleResult.EmptyWeek -> "На этой неделе нет занятий для копирования."
                ScheduleResult.Started -> "В этом занятии есть отметки. Его можно скопировать на другой день."
            }
        }
    }
    DraftStatus(draft, retryStorage)
    if (draft.awaitingRefresh && !busy) {
        MutedText("Программа сохранена. Потяни экран вниз, чтобы загрузить её.")
    }
    if (conflict) {
        Panel(highlighted = true) {
            Heading("Программа на сервере изменилась")
            MutedText("Черновик сохранён ниже. Сверь занятия перед сохранением.")
            TextButton(onClick = { showingServer = !showingServer }) {
                Text(if (showingServer) "Скрыть версию с сервера" else "Посмотреть версию с сервера")
            }
            if (showingServer) {
                if (server.sessions.isEmpty()) MutedText("Предстоящих занятий нет.")
                server.sessions.forEach { lesson ->
                    Text("${formatDate(lesson.date)} · ${lesson.title}")
                    if (lesson.rest && lesson.required) MutedText("Нужен отчёт")
                    lesson.ex.forEach { MutedText(it) }
                }
                TextButton(enabled = enabled, onClick = {
                    draft.reviewed(server)
                    confirm = false
                }) { Text("Сверил. Продолжить со своим черновиком") }
            }
        }
    }
    if (missingStarted.isNotEmpty()) {
        Panel(highlighted = true) {
            Heading("В программе появились отметки")
            MutedText("Верни начатые занятия на исходные даты, чтобы сохранить отметки клиента.")
            TextButton(enabled = enabled, onClick = {
                draft.restoreStartedLessons(missingStarted)
                error = null
            }) {
                Text("Вернуть начатые занятия")
            }
        }
    }
    if (!editing) ProgramImportPanel(calendar, draft, enabled) {
        error = null
        scheduleError = null
    }
    OutlinedButton(modifier = Modifier.fillMaxWidth(),
        enabled = enabled && draft.lessons.size in 1 until programLessonLimit && draft.lessons.any { programDate(it.date) != null },
        onClick = { picker = ChooseProgramDate.RepeatWeek }) { Text("Повторить неделю") }
    scheduleError?.let { StatusMessage(it, error = true) }
    draft.lessons.withIndex().sortedBy { it.value.date.ifBlank { "~" } }.forEachIndexed { order, (index, lesson) ->
        val locked = lesson.date in started
        Panel {
            Heading("Занятие ${order + 1}")
            if (locked) {
                MutedText("${formatDate(lesson.date)} · Есть отметки клиента")
            } else {
                OutlinedButton(enabled = enabled, onClick = { picker = ChooseProgramDate.Move(index) }) {
                    Text(if (lesson.date.isBlank()) "Выбрать дату" else "${formatDate(lesson.date)} · Изменить дату")
                }
            }
            if (lesson.rest) {
                Text("День отдыха")
            } else {
                Field("Название занятия", lesson.title, enabled) { value -> change(index) { it.copy(title = value) } }
                Field("Упражнения · по одному в строке", lesson.exercises, enabled, multiline = true) { value ->
                    change(index) { it.copy(exercises = value) }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TextButton(enabled = enabled && draft.lessons.size < programLessonLimit,
                    onClick = { picker = ChooseProgramDate.Copy(index) }) { Text("Копировать") }
                if (!locked && (editing || draft.lessons.size > 1)) {
                    TextButton(enabled = enabled, onClick = {
                        draft.lessons = draft.lessons.filterIndexed { i, _ -> i != index }
                        error = null
                    }) { Text("Убрать") }
                }
            }
        }
    }
    OutlinedButton(modifier = Modifier.fillMaxWidth(),
        enabled = enabled && draft.lessons.size < programLessonLimit, onClick = { picker = ChooseProgramDate.Add }) {
        Text("Добавить занятие")
    }
    if (editing) Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(confirm, { confirm = it }, enabled = enabled)
        Text("Подтверждаю правки в уже начатых занятиях")
    }
    if (overLimit) StatusMessage("В программе помещается до $programLessonLimit занятий.", error = true)
    error?.let { StatusMessage(it, error = true) }
    PrimaryAction(button, enabled = enabled && !conflict && missingStarted.isEmpty() && !overLimit) {
        val lessons = draft.lessons.map(LessonDraft::lesson)
        error = when {
            lessons.any { programDate(it.date)?.let(calendar::allows) != true } ->
                "Укажи дату каждого занятия с ${formatDate(today)} по ${formatDate(calendar.last.toString())}."
            lessons.map { it.date }.distinct().size != lessons.size -> "У занятий должны быть разные даты."
            lessons.any { !it.rest && (it.title.isBlank() || it.ex.isEmpty()) } -> "Добавь названия и упражнения."
            else -> null
        }
        if (error == null) save(lessons, confirm)
    }
}

@Composable
private fun DraftStatus(draft: LocalDraft<*>, retryStorage: () -> Unit) {
    val pending = draft.snapshot
    when {
        draft.storageError -> {
            StatusMessage("Не удалось обновить черновик на устройстве.", error = true)
            TextButton(onClick = retryStorage) { Text("Повторить сохранение") }
        }
        pending != null -> MutedText(
            if (pending == draft.storedSnapshot) "Черновик сохранён на устройстве" else "Сохраняю черновик…"
        )
    }
}

private data class ReportPhotoTarget(val id: Int, val file: String)

@Composable
private fun ReportForm(
    row: Record,
    date: String,
    draft: ReportDraft,
    busy: Boolean,
    api: TempoApi,
    photoPending: Boolean,
    pickPhoto: () -> Unit,
    retryStorage: () -> Unit,
) {
    DraftStatus(draft, retryStorage)
    if (row.reply.isNotBlank()) Panel(highlighted = true) {
        Heading("Ответ тренера")
        Text(row.reply, style = MaterialTheme.typography.bodyLarge)
    } else if (row.sent > 0) {
        val previous = row.previousReply
        if (previous == null) StatusMessage("Отчёт отправлен.")
        else Panel(highlighted = true) {
            Heading("Исправление ждёт проверки")
            MutedText("Ответ тренера на предыдущую версию")
            Text(previous)
        }
    }
    if (!draft.editing) {
        val displayed = if (draft.awaitingRefresh) {
            row.copy(values = draft.values, note = draft.note, images = draft.photos)
        } else row
        Panel {
            Heading("Отчёт за ${formatDate(date)}")
            ReportNumbers(displayed)
            if (displayed.note.isNotBlank()) Text(displayed.note)
            ReportAttachments(displayed.images, api)
            if (draft.sentNotice) {
                StatusMessage(if (draft.awaitingRefresh) "Отчёт принят. Потяни экран вниз для обновления." else "Отчёт отправлен.")
            }
            if (draft.awaitingRefresh) {
                draft.error?.let { StatusMessage(it, error = true) }
            } else {
                val action = if (draft.snapshot == null) "Исправить" else "Продолжить исправление"
                PrimaryAction(action, enabled = !busy) { draft.edit() }
            }
        }
        return
    }
    draft.conflict?.let { latest ->
        Panel(highlighted = true) {
            Heading("Отчёт на сервере изменился")
            MutedText("Здесь свежая версия. Твои правки остались в форме ниже.")
            ReportNumbers(latest)
            if (latest.note.isNotBlank()) Text(latest.note)
            ReportAttachments(latest.images, api)
            TextButton(enabled = !busy, onClick = draft::keepEditsAfterReview) { Text("Оставить мои правки") }
            TextButton(enabled = !busy, onClick = draft::useServerReport) { Text("Взять версию с сервера") }
        }
    }
    Panel {
        Heading("Снимки питания")
        ReportAttachments(
            draft.photos, api,
            moveEarlier = draft::movePhotoEarlier,
            remove = draft::removePhoto,
            editingEnabled = !busy && !photoPending,
        )
        if (draft.photoSlots > 0) OutlinedButton(
            modifier = Modifier.fillMaxWidth(), enabled = !busy && !photoPending, onClick = pickPhoto
        ) { Text("Добавить фото · ${draft.photos.size}/$MAX_REPORT_PHOTOS") }
        if (photoPending) MutedText("Выбираем и загружаем снимки…")
    }
    Panel {
        Heading("Калории и БЖУ")
        MutedText("Если приложил снимок, поля можно оставить пустыми.")
        for (start in listOf(0, 2)) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                for (index in start..start + 1) {
                    OutlinedTextField(
                        draft.fields[index],
                        { value -> draft.fields = draft.fields.mapIndexed { i, field -> if (i == index) value else field } },
                        Modifier.weight(1f), enabled = !busy, singleLine = true,
                        label = { Text(nutrientLabels[index]) },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        shape = RoundedCornerShape(12.dp),
                    )
                }
            }
        }
    }
    Field("Комментарий тренеру", draft.note, !busy, multiline = true) { draft.note = it }
    if (draft.hasUnavailablePhotos && draft.conflict == null) {
        StatusMessage("Убери снимки, которых больше нет в отчёте на сервере.", error = true)
    }
    MutedText("Дата отчёта: ${formatDate(date)}")
    if (row.sent > 0 && !draft.changed) MutedText("Измени данные или снимки, чтобы отправить исправление.")
}

@Composable
private fun ReportNumbers(row: Record) {
    row.values?.forEachIndexed { index, value ->
        if (value != null) MutedText("${nutrientLabels[index]}: $value")
    }
}

@Composable
private fun ReviewForm(
    row: Record,
    draft: CoachReplyDraft,
    busy: Boolean,
    api: TempoApi,
    fromQueue: Boolean,
    retryStorage: () -> Unit,
    review: () -> Unit,
    acknowledge: (CoachReplyDraftSnapshot) -> Unit,
) {
    val changed = draft.conflictsWith(row)
    val confirmed = draft.snapshot?.takeIf { it.matchesSavedReply(row) }
    Panel {
        Heading("Отчёт клиента")
        MutedText(if (row.reply.isBlank()) "Ждёт ответа" else "Ответ отправлен")
        ReportNumbers(row)
        if (row.note.isNotBlank()) Text(row.note)
        ReportAttachments(row.images, api)
        if (row.reply.isBlank()) row.previousReply?.let {
            MutedText("Предыдущий ответ тренера")
            Text(it)
        }
    }
    DraftStatus(draft, retryStorage)
    if (confirmed != null) {
        StatusMessage("Этот ответ уже сохранён на сервере.")
        TextButton(onClick = { acknowledge(confirmed) }, enabled = !busy) {
            Text(if (fromQueue) "Перейти к следующему отчёту" else "Убрать сохранённый черновик")
        }
    } else if (changed) {
        StatusMessage("Отчёт или ответ изменился. Твой текст сохранён в поле. Сверь его с новой версией.")
        TextButton(onClick = review, enabled = !busy) { Text("Сверил, продолжить с этим ответом") }
    }
}

@Composable
private fun Field(
    label: String,
    value: String,
    enabled: Boolean,
    multiline: Boolean = false,
    modifier: Modifier = Modifier,
    maxLines: Int = Int.MAX_VALUE,
    onChange: (String) -> Unit,
) {
    OutlinedTextField(value, onChange, modifier.fillMaxWidth(), enabled = enabled, label = { Text(label) },
        singleLine = !multiline, minLines = if (multiline) 2 else 1, maxLines = maxLines, shape = RoundedCornerShape(12.dp))
}

@Composable
private fun Heading(title: String) {
    Text(title, style = MaterialTheme.typography.titleLarge)
}
