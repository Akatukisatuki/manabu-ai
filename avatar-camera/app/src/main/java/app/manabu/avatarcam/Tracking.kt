package app.manabu.avatarcam

import kotlin.math.abs
import kotlin.math.max

/*
 * 解析結果をまとめたもの。Android にも MediaPipe にも頼らない計算だけを置く（テストしやすいように）。
 *
 * 座標はすべて「舞台の座標」: 写真の縦の長さを 2 として、中心が原点、右が +x、上が +y。
 * 横は -aspect..+aspect（aspect = 幅 / 高さ）。アバターを描く側も同じ座標を使う。
 */

class FaceTrack(
    val cx: Float, val cy: Float, // 頭の中心
    val size: Float, // 顔の大きさ
    val rot: FloatArray?, // 顔の向き（3x3 行優先）。カメラから見た向きそのまま
    val expressions: Map<String, Float>, // VRM 1.0 の表情の名前 → 0..1
)

/** 腕の向き（2 次元の単位ベクトル）。lower は手首が見えないとき null */
class ArmTrack(val upper: FloatArray, val lower: FloatArray?)

/** 肩の真ん中と、画面の左にある腕・右にある腕（見えないときは null） */
class BodyTrack(val neckX: Float, val neckY: Float, val screenLeft: ArmTrack?, val screenRight: ArmTrack?)

class Tracking(val aspect: Float, val face: FaceTrack?, val body: BodyTrack?)

object Track {
    /** 0..1 の画像の位置 → 舞台の座標 */
    fun stage(u: Float, v: Float, aspect: Float) = floatArrayOf((u * 2f - 1f) * aspect, 1f - v * 2f)

    /**
     * 顔。xs, ys は MediaPipe の顔の点（478 個、0..1）。
     * matrix は顔の向きの 4x4（並び順は列優先・行優先のどちらでもよい）。shapes は表情の強さ。
     */
    fun face(xs: FloatArray, ys: FloatArray, aspect: Float, matrix: FloatArray?, shapes: Map<String, Float>): FaceTrack {
        fun p(i: Int) = stage(xs[i], ys[i], aspect)
        val top = p(10); val chin = p(152); val r = p(234); val l = p(454)
        val width = dist(r, l)
        val height = dist(top, chin)
        val size = max(width, height / 1.25f)
        // 頭の中心: おでこと顎の真ん中から、少しおでこ側
        val cx = (top[0] + chin[0]) / 2 + (top[0] - chin[0]) * 0.12f
        val cy = (top[1] + chin[1]) / 2 + (top[1] - chin[1]) * 0.12f
        return FaceTrack(cx, cy, size, matrix?.let { rotationFrom(it) }, expressions(shapes))
    }

    /** 4x4 行列から回転を取り出す */
    fun rotationFrom(m: FloatArray): FloatArray? {
        if (m.size < 16) return null
        // 平行移動の z（カメラからの距離）は大きな負の値。それがどこにあるかで並び順を見分ける
        val colMajor = abs(m[14]) >= abs(m[11])
        val r = FloatArray(9)
        for (row in 0 until 3) for (c in 0 until 3) r[row * 3 + c] = if (colMajor) m[c * 4 + row] else m[row * 4 + c]
        return Mat.orthonormalize(r)
    }

    /** 体。xs, ys, vis は MediaPipe の体の点（33 個）。肩が見えないときは null */
    fun body(xs: FloatArray, ys: FloatArray, vis: FloatArray, aspect: Float): BodyTrack? {
        if (xs.size < 17) return null
        fun ok(i: Int) = vis[i] > 0.5f && xs[i] in -0.05f..1.05f && ys[i] in -0.05f..1.05f
        fun p(i: Int) = stage(xs[i], ys[i], aspect)
        if (!ok(11) || !ok(12)) return null
        val a = p(11); val b = p(12)
        fun arm(sh: Int, el: Int, wr: Int): ArmTrack? {
            if (!ok(el)) return null
            val s = p(sh); val e = p(el)
            val upper = unit(e[0] - s[0], e[1] - s[1]) ?: return null
            val lower = if (ok(wr)) p(wr).let { unit(it[0] - e[0], it[1] - e[1]) } else null
            return ArmTrack(upper, lower)
        }
        val armA = arm(11, 13, 15)
        val armB = arm(12, 14, 16)
        // ラベルの左右ではなく、画面のどちら側にあるかで分ける（鏡写しでも迷わない）
        val aIsLeft = a[0] < b[0]
        return BodyTrack(
            (a[0] + b[0]) / 2, (a[1] + b[1]) / 2,
            if (aIsLeft) armA else armB,
            if (aIsLeft) armB else armA,
        )
    }

    /** MediaPipe の表情（ARKit と同じ名前）→ VRM の表情 */
    fun expressions(s: Map<String, Float>): Map<String, Float> {
        fun g(n: String) = s[n] ?: 0f
        fun c(x: Float) = x.coerceIn(0f, 1f)
        val happy = c(((g("mouthSmileLeft") + g("mouthSmileRight")) / 2f - 0.2f) * 2.2f)
        val open = c((g("jawOpen") - 0.06f) * 2.2f)
        val ou = c((g("mouthPucker") + g("mouthFunnel") * 0.7f - 0.35f) * 1.8f) * (1f - open * 0.6f)
        // 笑うと目は「笑った目」になるので、まばたきはその分だけ弱める
        val bl = c((g("eyeBlinkLeft") - 0.3f) / 0.4f) * (1f - happy)
        val br = c((g("eyeBlinkRight") - 0.3f) / 0.4f) * (1f - happy)
        val surprised = c((g("browInnerUp") - 0.45f) * 2f) * (1f - happy)
        return mapOf(
            "happy" to happy, "aa" to open, "ou" to ou,
            "blinkLeft" to bl, "blinkRight" to br, "blink" to minOf(bl, br),
            "surprised" to surprised,
        )
    }

    private fun dist(a: FloatArray, b: FloatArray) = Mat.len(a[0] - b[0], a[1] - b[1], 0f)

    private fun unit(x: Float, y: Float): FloatArray? {
        val l = Mat.len(x, y, 0f)
        return if (l < 1e-4f) null else floatArrayOf(x / l, y / l)
    }
}
