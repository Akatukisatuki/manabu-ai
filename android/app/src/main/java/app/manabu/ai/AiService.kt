package app.manabu.ai

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.ServiceCompat
import java.io.File
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * 画面を閉じてもAIを動かし続けるためのサービス。
 * - AI本体（GGUF）のダウンロード
 * - 端末の中だけで動く llama-server の起動と停止（127.0.0.1 からしか届かない）
 */
class AiService : Service() {
    companion object {
        const val CH_RUN = "running"
        const val CH_DONE = "done"
        const val NOTE_RUN = 1
        private var wake: PowerManager.WakeLock? = null

        fun channels(ctx: Context) {
            val nm = ctx.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(CH_RUN, "AIの動作中", NotificationManager.IMPORTANCE_LOW))
            nm.createNotificationChannel(NotificationChannel(CH_DONE, "返事のお知らせ", NotificationManager.IMPORTANCE_DEFAULT))
        }

        fun send(ctx: Context, action: String, extra: (Intent) -> Unit = {}) {
            val i = Intent(ctx, AiService::class.java).setAction(action)
            extra(i)
            ctx.startForegroundService(i)
        }

        /** 返事を作っているあいだだけ、画面が消えてもCPUを眠らせない */
        @Synchronized fun busy(ctx: Context, on: Boolean) {
            if (on) {
                if (wake == null) wake = (ctx.getSystemService(Context.POWER_SERVICE) as PowerManager)
                    .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "manabu:generate").apply { setReferenceCounted(false) }
                wake?.acquire(10 * 60 * 1000L)
            } else wake?.let { if (it.isHeld) it.release() }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        channels(this)
        foreground("準備しています")
        when (intent?.action) {
            "download" -> download(intent.getStringExtra("id") ?: "", intent.getStringExtra("url") ?: "", intent.getLongExtra("size", 0))
            "start" -> startServer(intent.getStringExtra("id") ?: "")
            "stop" -> { stopServer(); stopIfIdle() }
            else -> stopIfIdle()
        }
        return START_NOT_STICKY
    }

    private fun foreground(text: String) {
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 1, Intent(this, AiService::class.java).setAction("stop"), PendingIntent.FLAG_IMMUTABLE)
        val n: Notification = Notification.Builder(this, CH_RUN)
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle("あなたを学ぶAI")
            .setContentText(text)
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, "AIを止める", stop).build())
            .build()
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
        ServiceCompat.startForeground(this, NOTE_RUN, n, type)
    }

    private fun stopIfIdle() {
        if (Ai.dlState != "running" && Ai.process == null) {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
    }

    // ---------- ダウンロード（途中から再開できる） ----------
    private fun download(id: String, url: String, size: Long) {
        if (Ai.dlState == "running") return
        if (!url.startsWith("https://huggingface.co/")) { Ai.dlState = "error"; Ai.dlError = "許可されていない場所です"; return }
        Ai.dlId = id; Ai.dlState = "running"; Ai.dlError = ""; Ai.dlCancel = false; Ai.dlTotal = size
        foreground("AI本体をダウンロードしています")
        thread(name = "download") {
            val part = Ai.partFile(this, id)
            val dest = Ai.modelFile(this, id)
            try {
                var have = if (part.exists()) part.length() else 0L
                var conn = open(url, have)
                if (have > 0 && conn.responseCode == 200) { have = 0; part.delete() } // 再開できない場所なら最初から
                if (conn.responseCode !in listOf(200, 206)) throw Exception("HTTP ${conn.responseCode}")
                val len = conn.getHeaderFieldLong("Content-Length", -1)
                if (len > 0) Ai.dlTotal = have + len
                Ai.dlDone = have
                RandomAccessFile(part, "rw").use { f ->
                    f.seek(have)
                    conn.inputStream.use { inp ->
                        val buf = ByteArray(1 shl 16)
                        while (true) {
                            if (Ai.dlCancel) throw Exception("中止しました")
                            val n = inp.read(buf)
                            if (n < 0) break
                            f.write(buf, 0, n)
                            Ai.dlDone += n
                        }
                    }
                }
                if (Ai.dlTotal > 0 && part.length() != Ai.dlTotal) throw Exception("途中で切れました（${part.length()} / ${Ai.dlTotal}）")
                if (!part.renameTo(dest)) throw Exception("保存できませんでした")
                Ai.dlState = "done"
            } catch (e: Exception) {
                Ai.dlState = "error"; Ai.dlError = e.message ?: e.toString()
            } finally {
                stopIfIdleOnMain()
            }
        }
    }

    private fun open(url: String, from: Long): HttpURLConnection {
        var u = URL(url)
        repeat(6) {
            val c = (u.openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 30000; readTimeout = 60000
                setRequestProperty("User-Agent", "manabu-ai")
                if (from > 0) setRequestProperty("Range", "bytes=$from-")
            }
            val code = c.responseCode
            if (code in 300..399) { u = URL(u, c.getHeaderField("Location")); c.disconnect() } else return c
        }
        throw Exception("転送が多すぎます")
    }

    private fun stopIfIdleOnMain() { android.os.Handler(mainLooper).post { if (Ai.process == null) stopIfIdle() else foreground("AIが動いています（${Ai.srvId}）") } }

    // ---------- llama-server ----------
    /** 最初は読める量を広げた設定（8192トークン、記憶の圧縮あり）で起動し、失敗したら前の設定で起動し直す */
    private fun startServer(id: String, safe: Boolean = false) {
        val model = Ai.modelFile(this, id)
        if (!model.exists()) { Ai.srvState = "error"; Ai.srvError = "AI本体がまだありません"; return }
        if (Ai.process != null && Ai.srvId == id && Ai.srvState != "error") return
        stopServer()
        Ai.srvId = id; Ai.srvState = "starting"; Ai.srvError = ""; Ai.clearLog()
        foreground("AIを起動しています")
        val bin = File(applicationInfo.nativeLibraryDir, "libllama_server.so")
        val threads = maxOf(2, minOf(6, Runtime.getRuntime().availableProcessors() - 2))
        val cmd = listOf(
            bin.absolutePath, "-m", model.absolutePath,
            "--host", "127.0.0.1", "--port", Ai.PORT.toString(),
            "-np", "1", "-t", threads.toString(),
            "--jinja", "--no-webui",
        ) + (if (safe) listOf("-c", "4096") else listOf("-c", "8192", "-fa", "on", "-ctk", "q8_0", "-ctv", "q8_0"))
        try {
            val p = ProcessBuilder(cmd).redirectErrorStream(true).directory(filesDir).start()
            Ai.process = p
            thread(name = "server-log") {
                try { p.inputStream.bufferedReader().forEachLine { Ai.addLog(it) } } catch (_: Exception) {}
                val code = try { p.waitFor() } catch (_: Exception) { -1 }
                if (Ai.process === p) {
                    Ai.process = null
                    if (!safe && Ai.srvState == "starting") {
                        android.os.Handler(mainLooper).post { startServer(id, true) }
                        return@thread
                    }
                    Ai.srvState = "error"; Ai.srvError = "AIが終了しました（コード $code）\n" + Ai.logTail(8)
                    android.os.Handler(mainLooper).post { stopIfIdle() }
                }
            }
            thread(name = "server-health") {
                val t0 = System.currentTimeMillis()
                while (Ai.process === p && Ai.srvState == "starting") {
                    try {
                        val c = URL("http://127.0.0.1:${Ai.PORT}/health").openConnection() as HttpURLConnection
                        c.connectTimeout = 1000; c.readTimeout = 2000
                        if (c.responseCode == 200) {
                            Ai.srvState = "ready"
                            android.os.Handler(mainLooper).post { foreground("AIが動いています") }
                        }
                        c.disconnect()
                    } catch (_: Exception) {}
                    if (System.currentTimeMillis() - t0 > 10 * 60 * 1000) { Ai.srvState = "error"; Ai.srvError = "起動に時間がかかりすぎました\n" + Ai.logTail(8) }
                    Thread.sleep(700)
                }
            }
        } catch (e: Exception) {
            Ai.process = null; Ai.srvState = "error"; Ai.srvError = "起動できませんでした: ${e.message}"
        }
    }

    private fun stopServer() {
        val p = Ai.process
        Ai.process = null
        if (p != null) { p.destroy(); thread { try { if (!p.waitFor(3, java.util.concurrent.TimeUnit.SECONDS)) p.destroyForcibly() } catch (_: Exception) {} } }
        Ai.srvState = "idle"; Ai.srvId = ""
        busy(this, false)
    }

    override fun onDestroy() { stopServer(); super.onDestroy() }
}
