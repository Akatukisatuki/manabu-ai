package app.manabu.avatarcam

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.provider.MediaStore
import android.util.Size
import android.util.TypedValue
import android.view.Gravity
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.CompoundButton
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.SeekBar
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.roundToInt

class MainActivity : ComponentActivity() {
    private lateinit var stage: AspectFrame
    private lateinit var photoView: ImageView
    private lateinit var avatarView: TextureView
    private lateinit var flash: View
    private lateinit var status: TextView
    private lateinit var avatar: AvatarRenderer

    private val prefs by lazy { getSharedPreferences("settings", Context.MODE_PRIVATE) }
    private val analysis: ExecutorService = Executors.newSingleThreadExecutor()
    private val io: ExecutorService = Executors.newSingleThreadExecutor()
    @Volatile private var processor: FrameProcessor? = null
    @Volatile private var front = true
    @Volatile private var eraseOn = true
    @Volatile private var avatarOn = true
    private var cameraProvider: ProcessCameraProvider? = null
    private var latest: FrameResult? = null
    private var lastFaceAt = 0L
    private var avatarReady = false

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) startCamera() else status("カメラを使う許可がないので、写真を撮れません。設定アプリから許可してください。")
    }

    private val pickAvatar = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) loadAvatarFrom(uri)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        front = prefs.getBoolean("front", true)
        eraseOn = prefs.getBoolean("erase", true)
        avatarOn = prefs.getBoolean("avatar", true)
        buildUi()

        avatar = AvatarRenderer(avatarView)
        avatar.sizeScale = prefs.getFloat("size", 1f)
        loadSavedAvatar()

        status("準備しています…")
        analysis.execute {
            try {
                processor = FrameProcessor(applicationContext)
                runOnUiThread { status(null) }
            } catch (e: Throwable) {
                runOnUiThread { status("解析の準備に失敗しました: ${e.message}") }
            }
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            startCamera()
        } else {
            askCamera.launch(Manifest.permission.CAMERA)
        }
    }

    override fun onResume() {
        super.onResume()
        avatar.start()
    }

    override fun onPause() {
        avatar.stop()
        super.onPause()
    }

    override fun onDestroy() {
        cameraProvider?.unbindAll()
        analysis.execute { processor?.close(); processor = null }
        analysis.shutdown()
        io.shutdown()
        avatar.destroy()
        super.onDestroy()
    }

    // ------------------------------------------------------------------ 画面

    private fun dp(v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics).roundToInt()

    private fun buildUi() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.BLACK)
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        // 上: 切りかえと大きさ
        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12f), dp(6f), dp(12f), dp(6f))
        }
        top.addView(toggle("アバター", avatarOn) { on ->
            avatarOn = on; prefs.edit().putBoolean("avatar", on).apply()
            if (!on) avatar.visible = false
        })
        top.addView(toggle("自分を消す", eraseOn) { on -> eraseOn = on; prefs.edit().putBoolean("erase", on).apply() })
        top.addView(TextView(this).apply {
            text = "大きさ"
            setTextColor(Color.WHITE)
            setPadding(dp(10f), 0, dp(4f), 0)
        })
        top.addView(SeekBar(this).apply {
            max = 120
            progress = ((prefs.getFloat("size", 1f) - 0.4f) * 100f).roundToInt().coerceIn(0, 120)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(s: SeekBar, p: Int, fromUser: Boolean) {
                    val v = 0.4f + p / 100f
                    avatar.sizeScale = v
                    prefs.edit().putFloat("size", v).apply()
                }
                override fun onStartTrackingTouch(s: SeekBar) {}
                override fun onStopTrackingTouch(s: SeekBar) {}
            })
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        root.addView(top)

        // 真ん中: 写真（背景）とアバターを重ねる
        val middle = FrameLayout(this)
        stage = AspectFrame(this)
        photoView = ImageView(this).apply { scaleType = ImageView.ScaleType.FIT_XY }
        avatarView = TextureView(this)
        flash = View(this).apply { setBackgroundColor(Color.WHITE); alpha = 0f }
        stage.addView(photoView, FrameLayout.LayoutParams(-1, -1))
        stage.addView(avatarView, FrameLayout.LayoutParams(-1, -1))
        stage.addView(flash, FrameLayout.LayoutParams(-1, -1))
        middle.addView(stage, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
        status = TextView(this).apply {
            setTextColor(Color.WHITE)
            setBackgroundColor(0x99000000.toInt())
            setPadding(dp(12f), dp(8f), dp(12f), dp(8f))
            visibility = View.GONE
        }
        middle.addView(status, FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply { topMargin = dp(12f) })
        root.addView(middle, LinearLayout.LayoutParams(-1, 0, 1f))

        // 下: アバター選び・シャッター・カメラ切りかえ
        val bottom = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(dp(16f), dp(12f), dp(16f), dp(16f))
        }
        val pick = Button(this).apply {
            text = "アバター"
            setOnClickListener { showAvatarMenu(it) }
        }
        val shutter = View(this).apply {
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.WHITE)
                setStroke(dp(5f), 0xFF2A8C9E.toInt())
            }
            contentDescription = "撮影"
            setOnClickListener { takePhoto() }
        }
        val flip = Button(this).apply {
            text = "切りかえ"
            setOnClickListener {
                front = !front
                prefs.edit().putBoolean("front", front).apply()
                avatar.resetSmoothing()
                bindCamera()
            }
        }
        bottom.addView(pick, LinearLayout.LayoutParams(0, -2, 1f))
        bottom.addView(shutter, LinearLayout.LayoutParams(dp(76f), dp(76f)).apply { marginStart = dp(16f); marginEnd = dp(16f) })
        bottom.addView(flip, LinearLayout.LayoutParams(0, -2, 1f))
        root.addView(bottom)

        setContentView(root)
    }

    private fun toggle(label: String, on: Boolean, change: (Boolean) -> Unit) = Switch(this).apply {
        text = label
        isChecked = on
        setTextColor(Color.WHITE)
        setPadding(0, 0, dp(10f), 0)
        setOnCheckedChangeListener { _: CompoundButton, v: Boolean -> change(v) }
    }

    private fun status(text: String?) {
        status.text = text ?: ""
        status.visibility = if (text == null) View.GONE else View.VISIBLE
    }

    // ------------------------------------------------------------------ カメラ

    private fun startCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            cameraProvider = future.get()
            bindCamera()
        }, ContextCompat.getMainExecutor(this))
    }

    private fun bindCamera() {
        val provider = cameraProvider ?: return
        provider.unbindAll()
        val selector = ResolutionSelector.Builder()
            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
            .setResolutionStrategy(ResolutionStrategy(Size(1280, 960), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
            .build()
        val useCase = ImageAnalysis.Builder()
            .setResolutionSelector(selector)
            .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .build()
        useCase.setAnalyzer(analysis) { onFrame(it) }
        val cam = if (front) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
        try {
            provider.bindToLifecycle(this, cam, useCase)
        } catch (e: Exception) {
            status("カメラを開けませんでした: ${e.message}")
        }
    }

    // 画像の入れ物は使い回す（毎コマ新しく作ると、メモリの掃除でカクつくので）。
    // 画面に出している1枚や撮影中の1枚を書きかえないよう、4枚を順番に使う
    private val pool = arrayOfNulls<Bitmap>(4)
    private var poolNext = 0
    private var srcBuf: Bitmap? = null

    private fun reuse(old: Bitmap?, w: Int, h: Int): Bitmap =
        if (old != null && old.width == w && old.height == h) old else Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)

    /** 解析用のスレッドで呼ばれる */
    private fun onFrame(img: ImageProxy) {
        val proc = processor
        if (proc == null) { img.close(); return }
        val result = try {
            val rot = img.imageInfo.rotationDegrees
            val mirror = front
            val plane = img.planes[0]
            val src = if (plane.pixelStride == 4 && plane.rowStride == img.width * 4) {
                reuse(srcBuf, img.width, img.height).also { srcBuf = it; plane.buffer.rewind(); it.copyPixelsFromBuffer(plane.buffer) }
            } else img.toBitmap()
            img.close()
            val w = if (rot % 180 == 0) src.width else src.height
            val h = if (rot % 180 == 0) src.height else src.width
            val i = poolNext; poolNext = (poolNext + 1) % pool.size
            val frame = reuse(pool[i], w, h).also { pool[i] = it }
            val m = Matrix().apply {
                postTranslate(-src.width / 2f, -src.height / 2f)
                postRotate(rot.toFloat())
                if (mirror) postScale(-1f, 1f) // 前のカメラは鏡のように
                postTranslate(w / 2f, h / 2f)
            }
            Canvas(frame).drawBitmap(src, m, Paint(Paint.FILTER_BITMAP_FLAG))
            if (src !== srcBuf) src.recycle()
            proc.process(frame, eraseOn && avatarOn && avatarReady)
        } catch (e: Throwable) {
            img.close()
            runOnUiThread { status("解析でエラー: ${e.message}") }
            return
        }
        runOnUiThread { show(result) }
    }

    private fun show(r: FrameResult) {
        if (isDestroyed) return
        latest = r
        stage.setAspect(r.frame.width, r.frame.height)
        photoView.setImageBitmap(r.frame)
        val now = SystemClock.uptimeMillis()
        val t = r.tracking
        if (t.face != null) {
            lastFaceAt = now
            avatar.update(t)
            avatar.visible = avatarOn && avatarReady
            if (status.text.startsWith("顔")) status(null)
        } else if (now - lastFaceAt > 600) {
            avatar.visible = false
            avatar.resetSmoothing()
            if (avatarOn && (status.visibility == View.GONE || status.text.startsWith("顔"))) status("顔が見つかりません。カメラに顔を向けてください")
        }
    }

    // ------------------------------------------------------------------ 撮影

    private fun takePhoto() {
        val r = latest ?: return
        val photo = r.frame.copy(Bitmap.Config.ARGB_8888, true)
        if (avatar.visible) {
            avatarView.getBitmap(photo.width, photo.height)?.let { a ->
                Canvas(photo).drawBitmap(a, 0f, 0f, null)
                a.recycle()
            }
        }
        flash.alpha = 0.85f
        flash.animate().alpha(0f).setDuration(350).start()
        io.execute {
            val ok = try { save(photo); true } catch (e: Exception) { false }
            photo.recycle()
            runOnUiThread {
                Toast.makeText(this, if (ok) "保存しました（写真の「AvatarCamera」フォルダ）" else "保存できませんでした", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun save(b: Bitmap) {
        val name = "avatar_" + SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date()) + ".jpg"
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, name)
            put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
            put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/AvatarCamera")
            put(MediaStore.Images.Media.IS_PENDING, 1)
        }
        val uri = contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: error("保存先を作れません")
        try {
            contentResolver.openOutputStream(uri)!!.use { b.compress(Bitmap.CompressFormat.JPEG, 92, it) }
            values.clear()
            values.put(MediaStore.Images.Media.IS_PENDING, 0)
            contentResolver.update(uri, values, null, null)
        } catch (e: Exception) {
            contentResolver.delete(uri, null, null)
            throw e
        }
    }

    // ------------------------------------------------------------------ アバターの読み込み

    private val savedAvatar get() = File(filesDir, "avatar.vrm")

    private fun showAvatarMenu(anchor: View) {
        PopupMenu(this, anchor).apply {
            menu.add(0, 1, 0, "VRM ファイルを読み込む")
            menu.add(0, 2, 1, "見本のアバターに戻す")
            setOnMenuItemClickListener {
                when (it.itemId) {
                    1 -> pickAvatar.launch(arrayOf("*/*"))
                    2 -> { savedAvatar.delete(); loadBytes(null, assets.open("sample.vrm").use { s -> s.readBytes() }, "見本のアバター") }
                }
                true
            }
            show()
        }
    }

    private fun loadSavedAvatar() {
        io.execute {
            val file = savedAvatar
            val bytes = try {
                if (file.exists()) file.readBytes() else null
            } catch (e: Exception) { null }
            val use = bytes ?: assets.open("sample.vrm").use { it.readBytes() }
            runOnUiThread { loadBytes(null, use, null) }
        }
    }

    private fun loadAvatarFrom(uri: Uri) {
        status("アバターを読み込んでいます…")
        io.execute {
            val bytes = try {
                contentResolver.openInputStream(uri)!!.use { it.readBytes() }
            } catch (e: Exception) {
                runOnUiThread { status(null); Toast.makeText(this, "ファイルを開けませんでした", Toast.LENGTH_LONG).show() }
                return@execute
            }
            runOnUiThread { status(null); loadBytes(uri, bytes, "読み込んだアバター") }
        }
    }

    /** uri があるときは、うまく読めたらアプリの中にしまって次回も使う */
    private fun loadBytes(uri: Uri?, bytes: ByteArray, label: String?) {
        try {
            val model = Vrm.parse(bytes)
            avatar.load(model)
            avatarReady = true
            avatar.resetSmoothing()
            if (uri != null) io.execute { runCatching { savedAvatar.writeBytes(bytes) } }
            if (label != null) {
                val name = model.title.ifBlank { label }
                Toast.makeText(this, "アバター: $name", Toast.LENGTH_SHORT).show()
            }
        } catch (e: Throwable) {
            Toast.makeText(this, "アバターを読み込めませんでした: ${e.message}", Toast.LENGTH_LONG).show()
            if (!avatarReady && uri == null) status("アバターを用意できませんでした")
        }
    }
}

/** 中身を、写真と同じ縦横の比に保って、できるだけ大きく置く */
class AspectFrame(context: Context) : FrameLayout(context) {
    private var aw = 3
    private var ah = 4

    fun setAspect(w: Int, h: Int) {
        if (w <= 0 || h <= 0 || (w == aw && h == ah)) return
        aw = w; ah = h
        requestLayout()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val maxW = MeasureSpec.getSize(widthMeasureSpec)
        val maxH = MeasureSpec.getSize(heightMeasureSpec)
        var w = maxW
        var h = (maxW.toLong() * ah / aw).toInt()
        if (h > maxH) { h = maxH; w = (maxH.toLong() * aw / ah).toInt() }
        super.onMeasure(MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY))
    }
}
