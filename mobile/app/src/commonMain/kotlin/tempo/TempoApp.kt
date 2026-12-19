package tempo

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.lightColorScheme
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import kotlin.io.encoding.Base64
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private val colors = lightColorScheme(
    primary = Color(0xFF1F654C),
    surface = Color(0xFFF9FAF6),
    surfaceVariant = Color(0xFFE2EBE3),
)
private val nutrientLabels = listOf("Калории, ккал", "Белки, г", "Жиры, г", "Углеводы, г")

@Composable
internal fun TempoApp(
    incomingInvite: String?,
    share: (String) -> Unit,
    pickPhoto: () -> Unit,
    photo: PhotoImport?,
    photoConsumed: () -> Unit,
) {
    var api by remember { mutableStateOf(TempoApi()) }
    val activeApi = api
    DisposableEffect(activeApi) { onDispose { activeApi.close() } }
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<State?>(null) }
    var program by remember { mutableStateOf<Program?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var login by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var joining by remember { mutableStateOf(false) }
    var selected by remember { mutableStateOf<Long?>(null) }
    var authoring by remember { mutableStateOf(false) }
    var invite by remember { mutableStateOf<Invite?>(null) }

    var photoTarget by remember { mutableStateOf<Pair<Long, String>?>(null) }

    fun clearSession() {
        api = TempoApi()
        state = null
        program = null
        selected = null
        authoring = false
        invite = null
        photoTarget = null
        photoConsumed()
        login = ""
        password = ""
        name = ""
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
                if (e.status == 401) clearSession()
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

    LaunchedEffect(incomingInvite) {
        inviteCode(incomingInvite.orEmpty())?.let {
            joining = true
            code = it
        }
    }

    LaunchedEffect(photo, photoTarget) {
        if (photo != null && photoTarget == null) photoConsumed()
    }

    MaterialTheme(colorScheme = colors) {
        Surface(modifier = Modifier.fillMaxSize()) {
            val current = state
            val scroll = rememberScrollState()
            LaunchedEffect(current?.u?.id, selected, authoring, invite) { scroll.scrollTo(0) }
            Column(
                modifier = Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).imePadding()
                    .verticalScroll(scroll).padding(horizontal = 20.dp, vertical = 16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Column(Modifier.widthIn(max = 590.dp).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("ТЕМП", style = MaterialTheme.typography.headlineLarge, color = MaterialTheme.colorScheme.primary)
                    if (current != null) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically) {
                            Text(if (current.u.coach == null) "Кабинет тренера" else "Кабинет клиента")
                            TextButton(enabled = !busy, onClick = {
                                run {
                                    try { api.logout() } finally { clearSession() }
                                }
                            }) { Text("Выйти") }
                        }
                    }
                    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    notice?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
                    when {
                        current == null -> {
                            Heading(if (joining) "Вход по приглашению" else "Вход")
                            if (joining) {
                                Field("Код или ссылка приглашения", code, !busy) { code = it }
                                Field("Имя", name, !busy) { name = it }
                            }
                            Field("Логин", login, !busy) { login = it }
                            OutlinedTextField(
                                password, { password = it }, Modifier.fillMaxWidth(), enabled = !busy,
                                label = { Text("Пароль") }, singleLine = true,
                                visualTransformation = PasswordVisualTransformation(),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                            )
                            Button(enabled = !busy && login.isNotBlank() && password.isNotBlank(), onClick = {
                                val token = if (joining) inviteCode(code) else ""
                                if (token == null) {
                                    error = "Вставь код или ссылку из приглашения."
                                } else run {
                                    api.authenticate(login.trim(), password, name, token)
                                    password = ""
                                    refresh()
                                    joining = false
                                    code = ""
                                }
                            }) { Text(if (joining) "Принять приглашение" else "Войти") }
                            TextButton(enabled = !busy, onClick = { joining = !joining; error = null }) {
                                Text(if (joining) "У меня уже есть аккаунт" else "У меня есть приглашение")
                            }
                        }
                        current.u.coach != null -> {
                            Heading("Программа")
                            TextButton(enabled = !busy, onClick = { run { refresh() } }) { Text("Обновить") }
                            val lessons = program?.sessions.orEmpty()
                            if (lessons.isEmpty()) Text("Тренер пока не назначил занятий.")
                            lessons.forEach { lesson ->
                                Block {
                                    Text(lesson.date)
                                    Heading(lesson.title)
                                    if (lesson.date == current.d && current.rows.size == 1) {
                                        val row = current.rows.single()
                                        lesson.ex.forEachIndexed { index, exercise ->
                                            Row(verticalAlignment = Alignment.CenterVertically) {
                                                Checkbox(index in row.done, {
                                                    run {
                                                        api.save(Save("tick", row.id, current.d, row.rev, i = index))
                                                        refresh()
                                                    }
                                                }, enabled = !busy)
                                                Text(exercise)
                                            }
                                        }
                                    } else lesson.ex.forEach { Text(it) }
                                }
                            }
                            current.rows.firstOrNull()?.let { row ->
                                key(row.id, current.d, row.sent) {
                                    val reportKey = row.id to current.d
                                    ReportForm(
                                        row, busy, api,
                                        pickPhoto = { photoTarget = reportKey; pickPhoto() },
                                        photo = photo.takeIf { photoTarget == reportKey },
                                        photoConsumed = { photoTarget = null; photoConsumed() },
                                    ) { values, note, images ->
                                        run {
                                            api.save(Save("report", row.id, current.d, row.rev, values, note, images))
                                            notice = "Отчёт отправлен."
                                            refresh()
                                        }
                                    }
                                }
                            }
                        }
                        invite != null -> {
                            val token = inviteCode(invite?.url.orEmpty())
                            Heading("Приглашение готово")
                            Text("Отправь его клиенту. Код одноразовый и действует до 30 минут.")
                            if (token != null) {
                                Button(onClick = { share("ТЕМП — приглашение\ntempo://invite/$token\nКод для ввода в ТЕМП:\n$token") }) {
                                    Text("Поделиться приглашением")
                                }
                                SelectionContainer { Text(token) }
                            }
                            OutlinedButton(onClick = { invite = null; authoring = false }) { Text("К клиентам") }
                        }
                        authoring -> {
                            Heading("Новая программа")
                            Text("Укажи даты занятий и упражнения. Готовую программу получит клиент по приглашению.")
                            ProgramForm(current.today, emptyList(), busy, "Создать приглашение") { lessons, _ ->
                                run { invite = api.invite(lessons) }
                            }
                            TextButton(enabled = !busy, onClick = { authoring = false; error = null }) { Text("Назад") }
                        }
                        selected != null -> {
                            val row = current.rows.firstOrNull { it.id == selected }
                            TextButton(enabled = !busy, onClick = {
                                selected = null
                                program = null
                                if (current.d != current.today) run { refresh() }
                            }) { Text("К клиентам") }
                            if (row != null) {
                                Heading(row.name)
                                Text(current.d)
                                if (row.sent > 0) {
                                    key(row.id, current.d, row.sent, row.reply) {
                                        ReviewForm(row, busy, api) { reply ->
                                            run {
                                                api.save(Save("reply", row.id, current.d, row.rev, reply = reply))
                                                notice = "Ответ отправлен."
                                                refresh(current.d)
                                            }
                                        }
                                    }
                                } else Text("За этот день отчёта пока нет.")
                                TextButton(enabled = !busy, onClick = { run { program = api.program(row.id) } }) {
                                    Text(if (program == null) "Открыть программу клиента" else "Загрузить программу заново")
                                }
                                program?.let { currentProgram ->
                                    key(row.id, currentProgram.stamp) {
                                        ProgramForm(current.today, currentProgram.sessions, busy, "Сохранить программу", true) { lessons, confirm ->
                                            run {
                                                api.updateProgram(row.id, lessons, currentProgram.stamp, confirm)
                                                program = api.program(row.id)
                                                refresh(current.d)
                                                notice = "Программа сохранена."
                                            }
                                        }
                                    }
                                }
                            } else Text("Клиент недоступен. Вернись к списку.")
                        }
                        else -> {
                            Button(enabled = !busy, onClick = { authoring = true; error = null }) {
                                Text("Программа для нового клиента")
                            }
                            TextButton(enabled = !busy, onClick = { run { refresh() } }) { Text("Обновить") }
                            Heading("Отчёты")
                            if (current.queue.isEmpty()) Text("Новых отчётов нет.")
                            current.queue.forEach { item ->
                                OutlinedButton(enabled = !busy, onClick = {
                                    run { refresh(item.day); program = null; selected = item.id }
                                }) { Text("${item.name} · ${item.day}") }
                            }
                            HorizontalDivider()
                            Heading("Клиенты")
                            if (current.rows.isEmpty()) Text("Клиенты появятся после принятия приглашения.")
                            current.rows.forEach { row ->
                                OutlinedButton(enabled = !busy, onClick = {
                                    run { refresh(); program = null; selected = row.id }
                                }) { Text(row.name) }
                            }
                        }
                    }
                }
            }
        }
    }
}

private data class LessonDraft(val date: String, val title: String, val exercises: String, val rest: Boolean = false, val required: Boolean = false)

@Composable
private fun ProgramForm(
    today: String,
    initial: List<Lesson>,
    busy: Boolean,
    button: String,
    editing: Boolean = false,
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
        error = null
    }
    drafts.forEachIndexed { index, draft ->
        Block {
            Text("Занятие ${index + 1}")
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
                TextButton(enabled = !busy, onClick = { drafts = drafts.filterIndexed { i, _ -> i != index } }) {
                    Text("Убрать занятие")
                }
            }
        }
    }
    OutlinedButton(enabled = !busy && drafts.size < 60, onClick = { drafts = drafts + LessonDraft("", "", "") }) {
        Text("Добавить занятие")
    }
    if (editing) Row(verticalAlignment = Alignment.CenterVertically) {
        Checkbox(confirm, { confirm = it }, enabled = !busy)
        Text("Подтверждаю правки в уже начатых занятиях")
    }
    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    Button(enabled = !busy, onClick = {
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
    }) { Text(button) }
}

@Composable
private fun ReportForm(
    row: Record,
    busy: Boolean,
    api: TempoApi,
    pickPhoto: () -> Unit,
    photo: PhotoImport?,
    photoConsumed: () -> Unit,
    send: (List<Double?>, String, List<String>) -> Unit,
) {
    var fields by remember { mutableStateOf(List(4) { row.values?.getOrNull(it)?.toString()?.removeSuffix(".0") ?: "" }) }
    var note by remember { mutableStateOf(row.note) }
    var photos by remember { mutableStateOf(row.images) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(photo) {
        if (photo != null) {
            error = photo.error
            if (photo.jpeg != null && photos.size < 4) photos = photos + photo.jpeg
            photoConsumed()
        }
    }
    Block {
        Heading("Отчёт за день")
        if (row.sent > 0) Text("Отчёт отправлен")
        if (row.reply.isNotBlank()) Text("Ответ тренера\n${row.reply}")
        photos.forEachIndexed { index, source ->
            key(index, source) {
                ReportPhoto(source, api)
                TextButton(enabled = !busy, onClick = { photos = photos.filterIndexed { i, _ -> i != index } }) {
                    Text("Убрать снимок ${index + 1}")
                }
            }
        }
        if (photos.size < 4) OutlinedButton(enabled = !busy, onClick = pickPhoto) { Text("Добавить снимок") }
        nutrientLabels.forEachIndexed { index, label ->
            OutlinedTextField(
                fields[index], { value -> fields = fields.mapIndexed { i, field -> if (i == index) value else field } },
                Modifier.fillMaxWidth(), enabled = !busy, singleLine = true, label = { Text(label) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
            )
        }
        Field("Комментарий", note, !busy, multiline = true) { note = it }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        Button(enabled = !busy, onClick = {
            val numbers = fields.map { it.trim().replace(',', '.').toDoubleOrNull() }
            val valid = numbers.withIndex().all { (i, n) ->
                n?.let { it in 0.0..99999.0 } ?: (photos.isNotEmpty() && fields[i].isBlank())
            }
            if (valid) { error = null; send(numbers, note, photos) }
            else error = "Проверь значения КБЖУ."
        }) { Text(if (row.sent > 0) "Отправить исправление" else "Отправить отчёт") }
    }
}

@Composable
private fun ReviewForm(row: Record, busy: Boolean, api: TempoApi, send: (String) -> Unit) {
    var reply by remember { mutableStateOf(row.reply) }
    Block {
        Heading("Отчёт клиента")
        nutrientLabels.forEachIndexed { i, label -> Text("$label · ${row.values?.getOrNull(i) ?: "—"}") }
        if (row.note.isNotBlank()) Text(row.note)
        row.images.forEach { source -> key(source) { ReportPhoto(source, api) } }
        Field("Ответ клиенту", reply, !busy, multiline = true) { reply = it }
        Button(enabled = !busy && reply.isNotBlank(), onClick = { send(reply) }) { Text("Отправить ответ") }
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
        singleLine = !multiline, minLines = if (multiline) 2 else 1)
}

@Composable
private fun Heading(title: String) {
    Text(title, style = MaterialTheme.typography.titleLarge)
}

@Composable
private fun Block(content: @Composable () -> Unit) {
    Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = Color.White)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { content() }
    }
}
