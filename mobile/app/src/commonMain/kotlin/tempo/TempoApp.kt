package tempo

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import kotlin.io.encoding.Base64
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private val nutrientLabels = listOf("Калории, ккал", "Белки, г", "Жиры, г", "Углеводы, г")

@Composable
internal fun TempoApp(
    incomingInvite: String?,
    share: (String) -> Unit,
    pickPhoto: () -> Unit,
    photo: PhotoImport?,
    photoConsumed: () -> Unit,
    sessionStore: SessionStore,
) {
    var api by remember { mutableStateOf(TempoApi()) }
    val activeApi = api
    DisposableEffect(activeApi) { onDispose { activeApi.close() } }
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<State?>(null) }
    var program by remember { mutableStateOf<Program?>(null) }
    var programEdited by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var restoring by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var login by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var joining by remember { mutableStateOf(false) }
    var selected by remember { mutableStateOf<Long?>(null) }
    var authoring by remember { mutableStateOf(false) }
    var invite by remember { mutableStateOf<Invite?>(null) }
    var tab by remember { mutableStateOf(TempoTab.Program) }

    var photoTarget by remember { mutableStateOf<Pair<Long, String>?>(null) }

    fun clearSession() {
        api = TempoApi()
        state = null
        program = null
        programEdited = false
        selected = null
        authoring = false
        invite = null
        photoTarget = null
        photoConsumed()
        login = ""
        password = ""
        passwordVisible = false
        name = ""
        restoring = false
    }

    suspend fun forgetSession() {
        if (!sessionStore.write(null)) {
            notice = "Не удалось удалить сохранённый вход на этом устройстве."
        }
    }

    fun run(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = null
        notice = null
        scope.launch {
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiFailure) {
                error = e.message
                if (e.status == 401) {
                    forgetSession()
                    clearSession()
                }
            } catch (_: Exception) {
                error = "Не удалось связаться с сервером ТЕМП. Проверь подключение и повтори."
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

    suspend fun enterCabinet() {
        refresh()
        tab = if (state?.u?.coach == null) TempoTab.Clients else TempoTab.Program
        restoring = false
    }

    fun closeDetail() {
        invite = null
        authoring = false
        selected = null
        program = null
        programEdited = false
        error = null
        notice = null
        state?.let { if (it.d != it.today) run { refresh() } }
    }

    LaunchedEffect(Unit) {
        run {
            val saved = sessionStore.read()?.takeIf(sessionTokenPattern::matches)
            if (saved == null) {
                restoring = false
            } else {
                api = TempoApi(saved)
                enterCabinet()
            }
        }
    }

    LaunchedEffect(incomingInvite) {
        inviteCode(incomingInvite.orEmpty())?.let {
            joining = true
            passwordVisible = false
            code = it
        }
    }

    LaunchedEffect(photo, photoTarget) {
        if (photo != null && photoTarget == null) photoConsumed()
    }

    TempoTheme {
        Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            val current = state
            val coach = current?.u?.coach == null
            val detail = authoring || invite != null || selected != null
            val reportRow = if (coach) null else current?.rows?.firstOrNull()
            val draft = remember(reportRow?.id, current?.d) { reportRow?.let(::ReportDraft) }
            LaunchedEffect(reportRow) {
                if (draft != null && !draft.edited && reportRow != null) draft.accept(reportRow)
            }
            val scroll = rememberScrollState()
            val refreshAvailable = current != null && !authoring && invite == null
            LaunchedEffect(current?.u?.id, selected, authoring, invite, joining, tab) { scroll.scrollTo(0) }
            Column(
                Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).imePadding(),
            ) {
                if (current != null) {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (detail) {
                            TextButton(::closeDetail, enabled = !busy) {
                                Text(if (tab == TempoTab.Queue) "‹  К отчётам" else "‹  К клиентам")
                            }
                            TempoBrand()
                        } else {
                            TempoBrand()
                            TextButton(enabled = !busy, onClick = {
                                run {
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
                                refreshing = true
                                try {
                                    val client = selected
                                    refresh(current.d.takeIf { client != null || draft?.edited == true })
                                    if (client != null && program != null && !programEdited &&
                                        state?.rows?.any { it.id == client } == true
                                    ) {
                                        program = api.program(client)
                                    }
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
                        error?.let { StatusMessage(it, error = true) }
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
                                    val token = if (joining) inviteCode(code) else ""
                                    if (token == null) {
                                        error = "Вставь код или ссылку из приглашения."
                                    } else run {
                                        val session = api.authenticate(login.trim(), password, name, token)
                                        password = ""
                                        passwordVisible = false
                                        joining = false
                                        code = ""
                                        restoring = true
                                        if (!sessionStore.write(session)) {
                                            notice = "Вход не удалось сохранить. При следующем открытии может понадобиться пароль."
                                        }
                                        enterCabinet()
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
                                ClientProgram(program?.sessions.orEmpty(), current, busy) { row, index ->
                                    run {
                                        api.save(Save("tick", row.id, current.d, row.rev, i = index))
                                        refresh()
                                    }
                                }
                            }
                            !coach -> {
                                PageTitle("Отчёт за день", formatDate(current.d))
                                if (reportRow == null || draft == null) {
                                    Panel { MutedText("Отчёт появится здесь, когда тренер назначит программу.") }
                                } else {
                                    val row = reportRow
                                    val reportKey = row.id to current.d
                                    ReportForm(
                                        row, draft, busy, api,
                                        pickPhoto = { photoTarget = reportKey; pickPhoto() },
                                        photo = photo.takeIf { photoTarget == reportKey },
                                        photoConsumed = { photoTarget = null; photoConsumed() },
                                    ) { values, note, images ->
                                        run {
                                            api.save(Save("report", row.id, current.d, draft.revisionFor(row), values, note, images))
                                            notice = "Отчёт отправлен."
                                            refresh()
                                            state?.rows?.firstOrNull()?.let(draft::accept)
                                        }
                                    }
                                }
                            }
                            invite != null -> {
                                val token = inviteCode(invite?.url.orEmpty())
                                PageTitle("Приглашение готово", "Отправь его клиенту. Код одноразовый и действует до 30 минут.")
                                if (token != null) {
                                    Panel(highlighted = true) {
                                        MutedText("Код приглашения")
                                        SelectionContainer { Text(token, style = MaterialTheme.typography.titleMedium) }
                                    }
                                    PrimaryAction("Поделиться приглашением", true) {
                                        share("ТЕМП — приглашение\ntempo://invite/$token\nКод для ввода в ТЕМП:\n$token")
                                    }
                                }
                            }
                            authoring -> {
                                PageTitle("Новая программа", "Клиент получит занятия по приглашению.")
                                ProgramForm(current.today, emptyList(), busy, "Создать приглашение") { lessons, _ ->
                                    run { invite = api.invite(lessons) }
                                }
                            }
                            selected != null -> {
                                val row = current.rows.firstOrNull { it.id == selected }
                                if (row != null) {
                                    PageTitle(row.name, formatDate(current.d))
                                    if (row.sent > 0) {
                                        key(row.id, current.d) {
                                            ReviewForm(row, busy, api) { reply, revision ->
                                                run {
                                                    api.save(Save("reply", row.id, current.d, revision, reply = reply))
                                                    notice = "Ответ отправлен."
                                                    refresh(current.d)
                                                }
                                            }
                                        }
                                    } else Panel { MutedText("За этот день отчёта пока нет.") }
                                    if (program == null) {
                                        OutlinedButton(modifier = Modifier.fillMaxWidth(),
                                            enabled = !busy, onClick = {
                                                run { program = api.program(row.id); programEdited = false }
                                            }) {
                                            Text("Открыть программу клиента")
                                        }
                                    }
                                    program?.let { currentProgram ->
                                        key(row.id, currentProgram.stamp) {
                                            ProgramForm(current.today, currentProgram.sessions, busy, "Сохранить программу",
                                                editing = true, onEdit = { programEdited = true }) { lessons, confirm ->
                                                run {
                                                    api.updateProgram(row.id, lessons, currentProgram.stamp, confirm)
                                                    program = api.program(row.id)
                                                    programEdited = false
                                                    refresh(current.d)
                                                    notice = "Программа сохранена."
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
                                    ListEntry(item.name, formatDate(item.day), !busy) {
                                        run { refresh(item.day); program = null; selected = item.id }
                                    }
                                }
                            }
                            else -> {
                                PageTitle("Клиенты", "Кабинет тренера")
                                PrimaryAction("Программа для нового клиента", !busy) { authoring = true; error = null }
                                if (current.rows.isEmpty()) Panel { MutedText("Клиенты появятся после принятия приглашения.") }
                                current.rows.forEach { row ->
                                    ListEntry(row.name, null, !busy) {
                                        run { refresh(); program = null; selected = row.id }
                                    }
                                }
                            }
                        }
                    }
                }
                if (current != null && !detail) {
                    TempoNavigation(coach, tab, current.queue.size) {
                        if (!busy && it != tab) {
                            tab = it
                            error = null
                            notice = null
                        }
                    }
                }
            }
        }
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
private fun ClientProgram(lessons: List<Lesson>, current: State, busy: Boolean, tick: (Record, Int) -> Unit) {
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
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(index in row.done, { tick(row, index) }, enabled = !busy,
                            modifier = Modifier.padding(end = 4.dp))
                        Text(exercise, style = MaterialTheme.typography.bodyLarge)
                    }
                }
            } else lesson.ex.forEach { Text(it, style = MaterialTheme.typography.bodyLarge) }
        }
    }
}

private val months = listOf("января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря")

private fun formatDate(date: String): String {
    val parts = date.split('-')
    val month = parts.getOrNull(1)?.toIntOrNull()?.let { months.getOrNull(it - 1) } ?: return date
    val day = parts.getOrNull(2)?.toIntOrNull() ?: return date
    return "$day $month"
}

private data class LessonDraft(val date: String, val title: String, val exercises: String, val rest: Boolean = false, val required: Boolean = false)

@Composable
private fun ProgramForm(
    today: String,
    initial: List<Lesson>,
    busy: Boolean,
    button: String,
    editing: Boolean = false,
    onEdit: () -> Unit = {},
    save: (List<Lesson>, Boolean) -> Unit,
) {
    var drafts by remember {
        mutableStateOf(initial.map { LessonDraft(it.date, it.title, it.ex.joinToString("\n"), it.rest, it.required) }
            .ifEmpty { if (editing) emptyList() else listOf(LessonDraft(today, "", "")) })
    }
    var confirm by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    fun change(index: Int, update: (LessonDraft) -> LessonDraft) {
        drafts = drafts.mapIndexed { i, draft -> if (i == index) update(draft) else draft }
        onEdit()
        error = null
    }
    drafts.forEachIndexed { index, draft ->
        Panel {
            Heading("Занятие ${index + 1}")
            Field("Дата · ГГГГ-ММ-ДД", draft.date, !busy) { value -> change(index) { it.copy(date = value) } }
            if (draft.rest) {
                Text("День отдыха")
            } else {
                Field("Название занятия", draft.title, !busy) { value -> change(index) { it.copy(title = value) } }
                Field("Упражнения · по одному в строке", draft.exercises, !busy, multiline = true) { value ->
                    change(index) { it.copy(exercises = value) }
                }
            }
            if (editing || drafts.size > 1) {
                TextButton(enabled = !busy, onClick = {
                    drafts = drafts.filterIndexed { i, _ -> i != index }
                    onEdit()
                }) {
                    Text("Убрать занятие")
                }
            }
        }
    }
    OutlinedButton(modifier = Modifier.fillMaxWidth(),
        enabled = !busy && drafts.size < 60, onClick = {
            drafts = drafts + LessonDraft("", "", "")
            onEdit()
        }) {
        Text("Добавить занятие")
    }
    if (editing) Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(confirm, { confirm = it }, enabled = !busy)
        Text("Подтверждаю правки в уже начатых занятиях")
    }
    error?.let { StatusMessage(it, error = true) }
    PrimaryAction(button, enabled = !busy) {
        val lessons = drafts.map { draft ->
            Lesson(draft.date.trim(), draft.title.trim(), draft.exercises.lines().map(String::trim)
                .filter(String::isNotEmpty), draft.rest, draft.required)
        }
        error = when {
            lessons.any { !Regex("\\d{4}-\\d{2}-\\d{2}").matches(it.date) || it.date < today } ->
                "Укажи дату каждого занятия начиная с ${today}."
            lessons.map { it.date }.distinct().size != lessons.size -> "У занятий должны быть разные даты."
            lessons.any { !it.rest && (it.title.isBlank() || it.ex.isEmpty()) } -> "Добавь названия и упражнения."
            else -> null
        }
        if (error == null) save(lessons, confirm)
    }
}

private class ReportDraft(row: Record) {
    private var savedFields = fieldsFrom(row)
    private var savedNote = row.note
    private var savedPhotos = row.images
    private var savedRevision = row.rev
    var fields by mutableStateOf(savedFields)
    var note by mutableStateOf(savedNote)
    var photos by mutableStateOf(savedPhotos)
    var error by mutableStateOf<String?>(null)
    val edited: Boolean get() = fields != savedFields || note != savedNote || photos != savedPhotos

    fun revisionFor(row: Record): Int =
        if (fieldsFrom(row) == savedFields && row.note == savedNote && row.images == savedPhotos) row.rev
        else savedRevision

    fun accept(row: Record) {
        savedFields = fieldsFrom(row)
        savedNote = row.note
        savedPhotos = row.images
        savedRevision = row.rev
        fields = savedFields
        note = savedNote
        photos = savedPhotos
    }

    private fun fieldsFrom(row: Record): List<String> =
        List(4) { row.values?.getOrNull(it)?.toString()?.removeSuffix(".0") ?: "" }
}

@Composable
private fun ReportForm(
    row: Record,
    draft: ReportDraft,
    busy: Boolean,
    api: TempoApi,
    pickPhoto: () -> Unit,
    photo: PhotoImport?,
    photoConsumed: () -> Unit,
    send: (List<Double?>, String, List<String>) -> Unit,
) {
    LaunchedEffect(photo) {
        if (photo != null) {
            draft.error = photo.error
            if (photo.jpeg != null && draft.photos.size < 4) draft.photos = draft.photos + photo.jpeg
            photoConsumed()
        }
    }
    if (row.reply.isNotBlank()) Panel(highlighted = true) {
        Heading("Ответ тренера")
        Text(row.reply, style = MaterialTheme.typography.bodyLarge)
    } else if (row.sent > 0) StatusMessage("Отчёт отправлен.")
    Panel {
        Heading("Снимки питания")
        if (draft.photos.isEmpty()) MutedText("Можно приложить до четырёх снимков дневника питания.")
        draft.photos.forEachIndexed { index, source ->
            key(index, source) {
                ReportPhoto(source, api)
                TextButton(enabled = !busy, onClick = { draft.photos = draft.photos.filterIndexed { i, _ -> i != index } }) {
                    Text("Убрать снимок ${index + 1}")
                }
            }
        }
        if (draft.photos.size < 4) OutlinedButton(modifier = Modifier.fillMaxWidth(), enabled = !busy, onClick = pickPhoto) {
            Text("Добавить снимок")
        }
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
    draft.error?.let { StatusMessage(it, error = true) }
    PrimaryAction(if (row.sent > 0) "Отправить исправление" else "Отправить отчёт", enabled = !busy) {
        val numbers = draft.fields.map { it.trim().replace(',', '.').toDoubleOrNull() }
        val valid = numbers.withIndex().all { (i, n) ->
            n?.let { it in 0.0..99999.0 } ?: (draft.photos.isNotEmpty() && draft.fields[i].isBlank())
        }
        if (valid) {
            draft.error = null
            send(numbers, draft.note, draft.photos)
        } else draft.error = "Проверь значения КБЖУ."
    }
}

private data class ReplyDraft(val text: String, val saved: String, val reportSent: Long, val revision: Int)

@Composable
private fun ReviewForm(row: Record, busy: Boolean, api: TempoApi, send: (String, Int) -> Unit) {
    var replyDraft by remember { mutableStateOf<ReplyDraft?>(null) }
    val reply = replyDraft?.text ?: row.reply
    LaunchedEffect(row.reply) { if (replyDraft?.text == row.reply) replyDraft = null }
    Panel {
        Heading("Отчёт клиента")
        for (start in listOf(0, 2)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                for (index in start..start + 1) {
                    Column(Modifier.weight(1f)) {
                        MutedText(nutrientLabels[index])
                        Text(row.values?.getOrNull(index)?.toString()?.removeSuffix(".0") ?: "—",
                            style = MaterialTheme.typography.titleLarge)
                    }
                }
            }
        }
        if (row.note.isNotBlank()) Text(row.note)
        row.images.forEach { source -> key(source) { ReportPhoto(source, api) } }
    }
    Field("Ответ клиенту", reply, !busy, multiline = true) { text ->
        replyDraft = if (text == row.reply) null
        else replyDraft?.copy(text = text) ?: ReplyDraft(text, row.reply, row.sent, row.rev)
    }
    PrimaryAction("Отправить ответ", !busy && reply.isNotBlank()) {
        val saved = replyDraft
        val revision = if (saved != null && (saved.saved != row.reply || saved.reportSent != row.sent)) saved.revision
        else row.rev
        send(reply, revision)
    }
}

internal data class PhotoImport(val jpeg: String? = null, val error: String? = null)

internal expect fun photoBitmap(bytes: ByteArray): ImageBitmap?

@Composable
private fun ReportPhoto(source: String, api: TempoApi) {
    var image by remember(source) { mutableStateOf<ImageBitmap?>(null) }
    var failed by remember(source) { mutableStateOf(false) }
    LaunchedEffect(source, api) {
        try {
            val bytes = if (source.startsWith("data:image/jpeg;base64,")) {
                Base64.decode(source.removePrefix("data:image/jpeg;base64,"))
            } else api.photo(source)
            image = photoBitmap(bytes)
            failed = image == null
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            failed = true
        }
    }
    image?.let {
        Image(it, "Снимок отчёта", Modifier.fillMaxWidth().heightIn(max = 300.dp))
    }
    if (failed) Text("Снимок не загрузился.", color = MaterialTheme.colorScheme.error)
}

@Composable
private fun Field(label: String, value: String, enabled: Boolean, multiline: Boolean = false, onChange: (String) -> Unit) {
    OutlinedTextField(value, onChange, Modifier.fillMaxWidth(), enabled = enabled, label = { Text(label) },
        singleLine = !multiline, minLines = if (multiline) 2 else 1, shape = RoundedCornerShape(12.dp))
}

@Composable
private fun Heading(title: String) {
    Text(title, style = MaterialTheme.typography.titleLarge)
}
