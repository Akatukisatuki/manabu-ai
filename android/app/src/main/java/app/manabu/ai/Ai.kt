package app.manabu.ai

import android.content.Context
import org.json.JSONObject
import java.io.File

/** アプリ全体で共有する状態（ダウンロードの進み具合と、AIサーバーの状態） */
object Ai {
    const val PORT = 8088

    @Volatile var dlId: String = ""
    @Volatile var dlState: String = "idle" // idle / running / done / error
    @Volatile var dlDone: Long = 0
    @Volatile var dlTotal: Long = 0
    @Volatile var dlError: String = ""
    @Volatile var dlCancel: Boolean = false

    @Volatile var srvId: String = ""
    @Volatile var srvState: String = "idle" // idle / starting / ready / error
    @Volatile var srvError: String = ""
    @Volatile var process: Process? = null
    private val log = ArrayDeque<String>()

    fun modelDir(ctx: Context): File = File(ctx.filesDir, "models").apply { mkdirs() }
    fun modelFile(ctx: Context, id: String): File = File(modelDir(ctx), safe(id) + ".gguf")
    fun partFile(ctx: Context, id: String): File = File(modelDir(ctx), safe(id) + ".gguf.part")
    private fun safe(id: String) = id.replace(Regex("[^A-Za-z0-9._-]"), "_")

    @Synchronized fun addLog(line: String) {
        log.addLast(line.take(300))
        while (log.size > 80) log.removeFirst()
    }
    @Synchronized fun logTail(n: Int = 20): String = log.toList().takeLast(n).joinToString("\n")
    @Synchronized fun clearLog() = log.clear()

    fun status(ctx: Context): String = JSONObject().apply {
        put("download", JSONObject().apply {
            put("id", dlId); put("state", dlState); put("done", dlDone); put("total", dlTotal); put("error", dlError)
        })
        put("server", JSONObject().apply {
            put("id", srvId); put("state", srvState); put("error", srvError); put("port", PORT)
        })
        put("freeBytes", ctx.filesDir.usableSpace)
    }.toString()
}
