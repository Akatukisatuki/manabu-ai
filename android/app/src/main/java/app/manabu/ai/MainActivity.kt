package app.manabu.ai

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.graphics.Color
import android.widget.FrameLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader

/** 画面は今のWebアプリ（assets の中身。https://appassets.androidplatform.net/www/ として見せる）をそのまま表示し、AIだけを端末の中の llama-server に任せる */
class MainActivity : Activity() {
    private lateinit var web: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        AiService.channels(this)
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/www/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        web = WebView(this)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            // ページ（https://appassets…）から端末内のAIサーバー（http://127.0.0.1）へつなぐため
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (u.host == "appassets.androidplatform.net") return false
                startActivity(Intent(Intent.ACTION_VIEW, u)); return true
            }
        }
        web.addJavascriptInterface(Bridge(), "ManabuNative")
        // Android 15 以降は画面の端まで描かれるので、状態バー・ナビゲーションバー・キーボードの分だけ内側に寄せる
        val root = FrameLayout(this).apply { setBackgroundColor(Color.WHITE); addView(web) }
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(root)
        WindowCompat.getInsetsController(window, root).apply { isAppearanceLightStatusBars = true; isAppearanceLightNavigationBars = true }
        if (savedInstanceState == null) web.loadUrl("https://appassets.androidplatform.net/www/index.html")
        else web.restoreState(savedInstanceState)
    }

    // バックアップ先のフォルダを選んだ結果。ずっと使えるように許可を保存して、画面に名前を返す
    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != PICK_FOLDER) return
        val uri = data?.data
        var name = ""
        if (resultCode == RESULT_OK && uri != null) {
            try {
                contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                Store.setFolder(this, uri)
                name = Store.folderName(this).ifEmpty { "選んだフォルダ" }
            } catch (_: Exception) {}
        }
        web.evaluateJavascript("window.__backupPicked&&window.__backupPicked(${org.json.JSONObject.quote(name)})", null)
    }

    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); web.saveState(outState) }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { if (web.canGoBack()) web.goBack() else moveTaskToBack(true) }

    // 画面を離れても JavaScript（返事の受け取りと学習）が動き続けるよう、WebView は止めない
    override fun onPause() { super.onPause() }

    private val PICK_FOLDER = 10
    private val chats = java.util.concurrent.ConcurrentHashMap<String, java.net.HttpURLConnection>()
    private fun deliver(id: String, kind: String, data: String) {
        val js = "window.__nchat&&window.__nchat(${org.json.JSONObject.quote(id)},${org.json.JSONObject.quote(kind)},${org.json.JSONObject.quote(data)})"
        web.post { web.evaluateJavascript(js, null) }
    }

    inner class Bridge {
        private val ctx get() = this@MainActivity.applicationContext

        @JavascriptInterface fun status(): String = Ai.status(ctx)
        @JavascriptInterface fun hasModel(id: String): Boolean = Ai.modelFile(ctx, id).exists()
        @JavascriptInterface fun download(id: String, url: String, size: Double) {
            AiService.send(ctx, "download") { it.putExtra("id", id).putExtra("url", url).putExtra("size", size.toLong()) }
        }
        @JavascriptInterface fun cancelDownload() { Ai.dlCancel = true }
        @JavascriptInterface fun deleteModel(id: String): Boolean {
            if (Ai.srvId == id) AiService.send(ctx, "stop")
            Ai.partFile(ctx, id).delete()
            return Ai.modelFile(ctx, id).delete()
        }
        @JavascriptInterface fun start(id: String) { AiService.send(ctx, "start") { it.putExtra("id", id) } }
        @JavascriptInterface fun stop() { AiService.send(ctx, "stop") }
        @JavascriptInterface fun busy(on: Boolean) { AiService.busy(ctx, on) }
        @JavascriptInterface fun log(): String = Ai.logTail(30)
        @JavascriptInterface fun notify(title: String, text: String) {
            val open = PendingIntent.getActivity(ctx, 2, Intent(ctx, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            val n = Notification.Builder(ctx, AiService.CH_DONE)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle(title).setContentText(text)
                .setStyle(Notification.BigTextStyle().bigText(text))
                .setContentIntent(open).setAutoCancel(true).build()
            ctx.getSystemService(NotificationManager::class.java).notify(2, n)
        }
        // 会話の通信は WebView を通さず、ここ（アプリ側）から端末内のAIサーバーへ送る。
        // 届いた分は window.__nchat(id, 種類, 中身) で少しずつ画面に渡す。
        @JavascriptInterface fun chatStart(body: String, stream: Boolean): String {
            val id = java.util.UUID.randomUUID().toString()
            kotlin.concurrent.thread(name = "chat") {
                var conn: java.net.HttpURLConnection? = null
                try {
                    conn = (java.net.URL("http://127.0.0.1:${Ai.PORT}/v1/chat/completions").openConnection() as java.net.HttpURLConnection).apply {
                        requestMethod = "POST"; doOutput = true
                        connectTimeout = 5000; readTimeout = 10 * 60 * 1000
                        setRequestProperty("Content-Type", "application/json")
                    }
                    chats[id] = conn
                    conn.outputStream.use { it.write(body.toByteArray()) }
                    val code = conn.responseCode
                    if (code !in 200..299) {
                        val err = (conn.errorStream ?: conn.inputStream)?.bufferedReader()?.readText() ?: ""
                        deliver(id, "error", "HTTP $code ${err.take(300)}"); return@thread
                    }
                    val reader = conn.inputStream.bufferedReader()
                    if (stream) {
                        while (true) {
                            val line = reader.readLine() ?: break
                            val t = line.trim()
                            if (!t.startsWith("data:")) continue
                            val d = t.removePrefix("data:").trim()
                            if (d == "[DONE]") break
                            deliver(id, "data", d)
                        }
                    } else deliver(id, "data", reader.readText())
                    deliver(id, "end", "")
                } catch (e: Exception) {
                    deliver(id, "error", e.message ?: e.toString())
                } finally {
                    chats.remove(id); conn?.disconnect()
                }
            }
            return id
        }
        @JavascriptInterface fun chatAbort(id: String) { kotlin.concurrent.thread { chats.remove(id)?.disconnect() } }
        // 記憶はアプリ専用のファイルに保存する（ブラウザの簡易保存より大きく、丈夫）
        @JavascriptInterface fun kvGet(key: String): String? = Store.get(ctx, key)
        @JavascriptInterface fun kvSet(key: String, value: String) { Store.set(ctx, key, value) }
        @JavascriptInterface fun backupFolder(): String = Store.folderName(ctx)
        @JavascriptInterface fun pickBackupFolder() {
            runOnUiThread {
                @Suppress("DEPRECATION")
                startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION), PICK_FOLDER)
            }
        }
        @JavascriptInterface fun writeBackup(text: String, month: String): String = Store.writeBackup(ctx, text, month)
        @JavascriptInterface fun readBackup(): String = Store.readBackup(ctx)
        @JavascriptInterface fun openUrl(url: String) {
            if (url.startsWith("https://")) runOnUiThread { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
        }
    }
}
