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
import androidx.webkit.WebViewAssetLoader

/** 画面は今のWebアプリ（assets/www）をそのまま表示し、AIだけを端末の中の llama-server に任せる */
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
        setContentView(web)
        if (savedInstanceState == null) web.loadUrl("https://appassets.androidplatform.net/www/index.html")
        else web.restoreState(savedInstanceState)
    }

    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); web.saveState(outState) }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { if (web.canGoBack()) web.goBack() else moveTaskToBack(true) }

    // 画面を離れても JavaScript（返事の受け取りと学習）が動き続けるよう、WebView は止めない
    override fun onPause() { super.onPause() }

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
        @JavascriptInterface fun openUrl(url: String) {
            if (url.startsWith("https://")) runOnUiThread { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
        }
    }
}
