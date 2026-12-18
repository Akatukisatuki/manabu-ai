package app.manabu.avatarcam

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.os.SystemClock
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.framework.image.ByteBufferExtractor
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import com.google.mediapipe.tasks.vision.imagesegmenter.ImageSegmenter
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import java.io.Closeable
import java.nio.ByteOrder
import kotlin.math.max
import kotlin.math.roundToInt

class FrameResult(val frame: Bitmap, val tracking: Tracking, val ms: Long)

class FrameProcessor(context: Context) : Closeable {
    private val face: FaceLandmarker = FaceLandmarker.createFromOptions(
        context,
        FaceLandmarker.FaceLandmarkerOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetPath("face_landmarker.task").build())
            .setRunningMode(RunningMode.VIDEO)
            .setNumFaces(1)
            .setOutputFaceBlendshapes(true)
            .setOutputFacialTransformationMatrixes(true)
            .build(),
    )
    private val pose: PoseLandmarker = PoseLandmarker.createFromOptions(
        context,
        PoseLandmarker.PoseLandmarkerOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetPath("pose_landmarker_lite.task").build())
            .setRunningMode(RunningMode.VIDEO)
            .setNumPoses(1)
            .build(),
    )
    private val segmenter: ImageSegmenter = ImageSegmenter.createFromOptions(
        context,
        ImageSegmenter.ImageSegmenterOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetPath("selfie_segmenter.tflite").build())
            .setRunningMode(RunningMode.VIDEO)
            .setOutputConfidenceMasks(true)
            .setOutputCategoryMask(false)
            .build(),
    )
    private val eraser = PersonEraser()
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
    private var lastTs = 0L

    /** frame は書きかえてよい画像。人を消すときは、この画像の上に塗りつぶしを重ねて返す */
    fun process(frame: Bitmap, erase: Boolean): FrameResult {
        val t0 = SystemClock.uptimeMillis()
        val ts = max(lastTs + 1, t0).also { lastTs = it }
        val w = frame.width; val h = frame.height
        val aspect = w.toFloat() / h
        // 解析は縮めた画像で（位置は 0..1 で返るので、大きさは関係ない）
        val dw = 480
        val det = if (w > dw) Bitmap.createScaledBitmap(frame, dw, (dw * h / w.toFloat()).roundToInt(), true) else frame
        val image = BitmapImageBuilder(det).build()

        val faceTrack = face.detectForVideo(image, ts).let { r ->
            val lms = r.faceLandmarks().firstOrNull() ?: return@let null
            val shapes = HashMap<String, Float>()
            r.faceBlendshapes().orElse(null)?.firstOrNull()?.forEach { shapes[it.categoryName()] = it.score() }
            val m = r.facialTransformationMatrixes().orElse(null)?.firstOrNull()
            faceOf(lms, aspect, m, shapes)
        }
        val bodyTrack = pose.detectForVideo(image, ts).landmarks().firstOrNull()?.let { bodyOf(it, aspect) }

        if (erase && faceTrack != null) {
            val sw = 192
            val sh = (sw * h / w.toFloat()).roundToInt()
            val small = Bitmap.createScaledBitmap(det, sw, sh, true)
            val seg = segmenter.segmentForVideo(BitmapImageBuilder(small).build(), ts)
            val masks = seg.confidenceMasks().orElse(null)
            if (!masks.isNullOrEmpty()) {
                val mask = masks.last() // 1 つだけなら人、2 つなら [背景, 人]
                val buf = ByteBufferExtractor.extract(mask).order(ByteOrder.nativeOrder()).asFloatBuffer()
                val mw = mask.width; val mh = mask.height
                val raw = FloatArray(mw * mh).also { buf.get(it) }
                val m = if (mw == sw && mh == sh) raw else FloatArray(sw * sh) { i ->
                    val x = (i % sw) * mw / sw; val y = (i / sw) * mh / sh
                    raw[y * mw + x]
                }
                masks.forEach { it.close() }
                val px = IntArray(sw * sh).also { small.getPixels(it, 0, sw, 0, 0, sw, sh) }
                val overlay = Bitmap.createBitmap(eraser.erase(px, m, sw, sh), sw, sh, Bitmap.Config.ARGB_8888)
                Canvas(frame).drawBitmap(overlay, null, Rect(0, 0, w, h), paint)
                overlay.recycle()
            }
            small.recycle()
        }
        if (det !== frame) det.recycle()
        return FrameResult(frame, Tracking(aspect, faceTrack, bodyTrack), SystemClock.uptimeMillis() - t0)
    }

    private fun faceOf(lms: List<NormalizedLandmark>, aspect: Float, m: FloatArray?, s: Map<String, Float>) =
        Track.face(FloatArray(lms.size) { lms[it].x() }, FloatArray(lms.size) { lms[it].y() }, aspect, m, s)

    private fun bodyOf(lms: List<NormalizedLandmark>, aspect: Float) = Track.body(
        FloatArray(lms.size) { lms[it].x() }, FloatArray(lms.size) { lms[it].y() },
        FloatArray(lms.size) { lms[it].visibility().orElse(1f) }, aspect,
    )

    override fun close() {
        face.close(); pose.close(); segmenter.close()
    }
}
