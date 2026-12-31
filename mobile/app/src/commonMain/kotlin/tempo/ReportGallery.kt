package tempo

import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlin.io.encoding.Base64
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

@Composable
internal fun ReportAttachments(
    photos: List<String>,
    api: TempoApi,
    moveEarlier: ((Int) -> Unit)? = null,
    remove: ((Int) -> Unit)? = null,
    editingEnabled: Boolean = true,
) {
    val previews = remember(photos, api) { photos.distinct().associateWith { PhotoPreview() } }
    previews.forEach { (source, preview) ->
        key(source) {
            LaunchedEffect(preview, preview.retry) { preview.load(source, api) }
        }
    }
    var opened by remember(photos) { mutableStateOf<Int?>(null) }
    var restoreFocus by remember(photos) { mutableStateOf<Int?>(null) }
    val focusTargets = remember(photos) { List(photos.size) { FocusRequester() } }
    LaunchedEffect(opened, restoreFocus) {
        if (opened == null) restoreFocus?.let {
            focusTargets[it].requestFocus()
            restoreFocus = null
        }
    }
    photos.chunked(2).forEachIndexed { pairIndex, pair ->
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            pair.forEachIndexed { column, source ->
                val index = pairIndex * 2 + column
                val label = "Снимок ${index + 1} из ${photos.size}"
                key(index, source) {
                    Column(Modifier.weight(1f)) {
                        Box(
                            Modifier.fillMaxWidth().height(64.dp)
                                .focusRequester(focusTargets[index])
                                .semantics { contentDescription = label }
                                .clickable(role = Role.Button, onClickLabel = "Открыть") {
                                    opened = index
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            GalleryPhoto(previews.getValue(source), label, Modifier.fillMaxSize(),
                                ContentScale.Crop, interactive = false)
                        }
                        if (moveEarlier != null && index > 0) {
                            TextButton(
                                enabled = editingEnabled,
                                modifier = Modifier.semantics { contentDescription = "Переместить снимок ${index + 1} выше" },
                                onClick = { moveEarlier(index) },
                            ) { Text("Выше") }
                        }
                        if (remove != null) {
                            TextButton(enabled = editingEnabled, onClick = { remove(index) }) {
                                Text("Убрать снимок ${index + 1}")
                            }
                        }
                    }
                }
            }
        }
    }
    opened?.let { index ->
        ReportGallery(photos.map(previews::getValue), index) {
            restoreFocus = index
            opened = null
        }
    }
}

@Composable
private fun ReportGallery(photos: List<PhotoPreview>, first: Int, close: () -> Unit) {
    Dialog(onDismissRequest = close, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            val pager = rememberPagerState(initialPage = first) { photos.size }
            val scope = rememberCoroutineScope()
            var scale by remember(pager.currentPage) { mutableStateOf(1f) }
            var pan by remember(pager.currentPage) { mutableStateOf(Offset.Zero) }
            var viewport by remember { mutableStateOf(IntSize.Zero) }
            val page = pager.currentPage
            val counter = "Снимок ${page + 1} из ${photos.size}"
            val transform = rememberTransformableState { zoom, delta, _ ->
                scale = (scale * zoom).coerceIn(1f, 4f)
                val limitX = viewport.width * (scale - 1) / 2
                val limitY = viewport.height * (scale - 1) / 2
                pan = Offset(
                    (pan.x + delta.x).coerceIn(-limitX, limitX),
                    (pan.y + delta.y).coerceIn(-limitY, limitY),
                )
            }
            Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).padding(12.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(counter, Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite })
                    TextButton(onClick = close) { Text("Закрыть") }
                }
                HorizontalPager(
                    state = pager, userScrollEnabled = scale == 1f,
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                ) { index ->
                    Box(
                        Modifier.fillMaxSize().clipToBounds()
                            .onSizeChanged { if (index == page) viewport = it }
                            .transformable(transform, canPan = { scale > 1f && index == page }),
                        contentAlignment = Alignment.Center,
                    ) {
                        GalleryPhoto(photos[index], "Снимок ${index + 1} из ${photos.size}",
                            Modifier.fillMaxSize().graphicsLayer {
                                if (index == page) {
                                    scaleX = scale
                                    scaleY = scale
                                    translationX = pan.x
                                    translationY = pan.y
                                }
                            }, ContentScale.Fit, interactive = true)
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(enabled = page > 0, onClick = {
                        scope.launch { pager.animateScrollToPage((page - 1).coerceAtLeast(0)) }
                    }) { Text("Предыдущий") }
                    TextButton(onClick = {
                        scale = if (scale > 1f) 1f else 2f
                        pan = Offset.Zero
                    }) { Text(if (scale > 1f) "Сбросить масштаб" else "Увеличить") }
                    TextButton(enabled = page < photos.lastIndex, onClick = {
                        scope.launch { pager.animateScrollToPage((page + 1).coerceAtMost(photos.lastIndex)) }
                    }) { Text("Следующий") }
                }
            }
        }
    }
}

internal expect fun photoBitmap(bytes: ByteArray): ImageBitmap?

private class PhotoPreview {
    var image by mutableStateOf<ImageBitmap?>(null)
        private set
    var failed by mutableStateOf(false)
        private set
    var retry by mutableStateOf(0)

    suspend fun load(source: String, api: TempoApi) {
        failed = false
        try {
            val prefix = "data:image/jpeg;base64,"
            val bytes = if (source.startsWith(prefix)) Base64.decode(source.removePrefix(prefix)) else api.photo(source)
            image = photoBitmap(bytes)
            failed = image == null
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            failed = true
        }
    }
}

@Composable
private fun GalleryPhoto(
    preview: PhotoPreview, label: String, modifier: Modifier,
    contentScale: ContentScale, interactive: Boolean,
) {
    val bitmap = preview.image
    when {
        bitmap != null -> Image(bitmap, if (interactive) label else null, modifier, contentScale = contentScale)
        preview.failed -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text("Снимок не загрузился.", color = MaterialTheme.colorScheme.error)
            if (interactive) TextButton(onClick = { preview.retry++ }) { Text("Повторить") }
        }
        else -> Text(if (interactive) "Загружаем снимок…" else "Загрузка…")
    }
}
