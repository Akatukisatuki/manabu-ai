package app.manabu.avatarcam

import kotlin.math.max
import kotlin.math.min

/**
 * 人が写っている所を、まわりの背景の色で塗りつぶす。
 * 小さい画像（例 192x256）で計算し、結果は「塗る色＋どれだけ塗るか（不透明度）」の画像で返す。
 * 呼ぶ側がそれを写真の大きさに広げて重ねる。
 *
 * 塗りつぶしは push-pull 法: 背景だけを縮小しながら平均し、穴の所を粗い段から順に埋め戻す。
 */
class PersonEraser {
    private var w = 0
    private var h = 0
    private lateinit var tmp: FloatArray
    private lateinit var grown: FloatArray
    private lateinit var soft: FloatArray
    private lateinit var out: IntArray

    /**
     * pixels: 小さい画像の色（ARGB）, mask: 同じ大きさの「人らしさ」0..1。
     * 戻り値: 同じ大きさの ARGB の並び（人の所ほど不透明）。次に呼ぶと書きかわる。
     */
    fun erase(pixels: IntArray, mask: FloatArray, width: Int, height: Int): IntArray {
        if (width != w || height != h) {
            w = width; h = height
            tmp = FloatArray(w * h); grown = FloatArray(w * h); soft = FloatArray(w * h); out = IntArray(w * h)
        }
        // 人の輪郭を少し太らせてから（髪の毛のはみ出し対策）、ふちをぼかす
        maxFilter(mask, grown, 3)
        boxBlur(grown, soft, 2)

        val known = FloatArray(w * h) { if (grown[it] < 0.3f) 1f else 0f }
        val filled = pushPull(pixels, known, w, h)

        for (i in 0 until w * h) {
            val a = smooth((soft[i] - 0.12f) / 0.38f)
            out[i] = ((a * 255f).toInt() shl 24) or (filled[i] and 0xFFFFFF)
        }
        return out
    }

    private fun smooth(x: Float): Float {
        val t = x.coerceIn(0f, 1f)
        return t * t * (3 - 2 * t)
    }

    private fun maxFilter(src: FloatArray, dst: FloatArray, r: Int) {
        for (y in 0 until h) for (x in 0 until w) {
            var m = 0f
            for (k in max(0, x - r)..min(w - 1, x + r)) m = max(m, src[y * w + k])
            tmp[y * w + x] = m
        }
        for (y in 0 until h) for (x in 0 until w) {
            var m = 0f
            for (k in max(0, y - r)..min(h - 1, y + r)) m = max(m, tmp[k * w + x])
            dst[y * w + x] = m
        }
    }

    private fun boxBlur(src: FloatArray, dst: FloatArray, r: Int) {
        for (y in 0 until h) for (x in 0 until w) {
            var s = 0f; var n = 0
            for (k in max(0, x - r)..min(w - 1, x + r)) { s += src[y * w + k]; n++ }
            tmp[y * w + x] = s / n
        }
        for (y in 0 until h) for (x in 0 until w) {
            var s = 0f; var n = 0
            for (k in max(0, y - r)..min(h - 1, y + r)) { s += tmp[k * w + x]; n++ }
            dst[y * w + x] = s / n
        }
    }

    private class Level(val w: Int, val h: Int) {
        val r = FloatArray(w * h); val g = FloatArray(w * h); val b = FloatArray(w * h); val a = FloatArray(w * h)
    }

    private fun pushPull(px: IntArray, known: FloatArray, w0: Int, h0: Int): IntArray {
        val levels = ArrayList<Level>()
        val l0 = Level(w0, h0)
        for (i in 0 until w0 * h0) {
            val k = known[i]; val c = px[i]
            l0.r[i] = ((c shr 16) and 255) * k; l0.g[i] = ((c shr 8) and 255) * k; l0.b[i] = (c and 255) * k; l0.a[i] = k
        }
        levels.add(l0)
        // 縮める（重みつき平均。色は重みを掛けた形で持つ）
        while (levels.last().w > 1 || levels.last().h > 1) {
            val f = levels.last()
            val c = Level((f.w + 1) / 2, (f.h + 1) / 2)
            for (y in 0 until c.h) for (x in 0 until c.w) {
                var r = 0f; var g = 0f; var b = 0f; var a = 0f
                for (dy in 0..1) for (dx in 0..1) {
                    val fx = 2 * x + dx; val fy = 2 * y + dy
                    if (fx < f.w && fy < f.h) {
                        val i = fy * f.w + fx
                        r += f.r[i]; g += f.g[i]; b += f.b[i]; a += f.a[i]
                    }
                }
                val i = y * c.w + x
                if (a > 0f) {
                    val k = min(a, 1f) / a
                    c.r[i] = r * k; c.g[i] = g * k; c.b[i] = b * k; c.a[i] = min(a, 1f)
                }
            }
            levels.add(c)
        }
        // 広げながら穴を埋める（粗い段をなめらかに引き伸ばして足す）
        for (li in levels.size - 2 downTo 0) {
            val f = levels[li]; val c = levels[li + 1]
            for (y in 0 until f.h) for (x in 0 until f.w) {
                val i = y * f.w + x
                val fa = f.a[i]
                if (fa >= 1f) continue
                val sx = ((x + 0.5f) / 2f - 0.5f).coerceIn(0f, (c.w - 1).toFloat())
                val sy = ((y + 0.5f) / 2f - 0.5f).coerceIn(0f, (c.h - 1).toFloat())
                val x0 = sx.toInt(); val y0 = sy.toInt()
                val x1 = min(x0 + 1, c.w - 1); val y1 = min(y0 + 1, c.h - 1)
                val tx = sx - x0; val ty = sy - y0
                fun s(arr: FloatArray): Float {
                    val top = arr[y0 * c.w + x0] * (1 - tx) + arr[y0 * c.w + x1] * tx
                    val bot = arr[y1 * c.w + x0] * (1 - tx) + arr[y1 * c.w + x1] * tx
                    return top * (1 - ty) + bot * ty
                }
                val k = 1f - fa
                f.r[i] += k * s(c.r); f.g[i] += k * s(c.g); f.b[i] += k * s(c.b); f.a[i] += k * s(c.a)
            }
        }
        val res = IntArray(w0 * h0)
        for (i in 0 until w0 * h0) {
            val a = l0.a[i]
            res[i] = if (a > 1e-4f) {
                val r = (l0.r[i] / a).toInt().coerceIn(0, 255)
                val g = (l0.g[i] / a).toInt().coerceIn(0, 255)
                val b = (l0.b[i] / a).toInt().coerceIn(0, 255)
                (r shl 16) or (g shl 8) or b
            } else 0x808080
        }
        return res
    }
}
