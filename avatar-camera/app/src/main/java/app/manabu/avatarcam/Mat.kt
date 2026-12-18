package app.manabu.avatarcam

import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * 小さな行列の計算。
 * 3x3 の回転は「行優先」（r*3+c）、Filament の 4x4 は「列優先」（c*4+r）で持つ。
 */
object Mat {
    fun identity3() = floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f)

    fun mul(a: FloatArray, b: FloatArray): FloatArray {
        val o = FloatArray(9)
        for (r in 0 until 3) for (c in 0 until 3) {
            o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]
        }
        return o
    }

    fun mul(vararg ms: FloatArray): FloatArray = ms.reduce { acc, m -> mul(acc, m) }

    fun transpose(a: FloatArray) = floatArrayOf(a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8])

    fun apply(a: FloatArray, v: FloatArray) = floatArrayOf(
        a[0] * v[0] + a[1] * v[1] + a[2] * v[2],
        a[3] * v[0] + a[4] * v[1] + a[5] * v[2],
        a[6] * v[0] + a[7] * v[1] + a[8] * v[2],
    )

    fun rotZ(a: Float): FloatArray {
        val c = cos(a); val s = sin(a)
        return floatArrayOf(c, -s, 0f, s, c, 0f, 0f, 0f, 1f)
    }

    fun rotY(a: Float): FloatArray {
        val c = cos(a); val s = sin(a)
        return floatArrayOf(c, 0f, s, 0f, 1f, 0f, -s, 0f, c)
    }

    /** 4x4（列優先）から、大きさを除いた回転だけを取り出す */
    fun rotationOf(m4: FloatArray): FloatArray {
        val o = FloatArray(9)
        for (c in 0 until 3) {
            val l = len(m4[c * 4], m4[c * 4 + 1], m4[c * 4 + 2]).coerceAtLeast(1e-8f)
            for (r in 0 until 3) o[r * 3 + c] = m4[c * 4 + r] / l
        }
        return o
    }

    fun scaleOf(m4: FloatArray) = floatArrayOf(
        len(m4[0], m4[1], m4[2]), len(m4[4], m4[5], m4[6]), len(m4[8], m4[9], m4[10]),
    )

    fun translationOf(m4: FloatArray) = floatArrayOf(m4[12], m4[13], m4[14])

    /** 位置 t・回転 r・大きさ s から 4x4（列優先）を作る */
    fun compose(t: FloatArray, r: FloatArray, s: FloatArray): FloatArray {
        val m = FloatArray(16)
        for (c in 0 until 3) for (row in 0 until 3) m[c * 4 + row] = r[row * 3 + c] * s[c]
        m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; m[15] = 1f
        return m
    }

    /** 線形部分 a（3x3, 大きさ込み）と位置 t から 4x4 を作る */
    fun affine(a: FloatArray, t: FloatArray): FloatArray {
        val m = FloatArray(16)
        for (c in 0 until 3) for (row in 0 until 3) m[c * 4 + row] = a[row * 3 + c]
        m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; m[15] = 1f
        return m
    }

    fun scale(a: FloatArray, k: Float) = FloatArray(9) { a[it] * k }

    /** 少しずれた回転を、正しい回転に戻す（列ごとに直交化） */
    fun orthonormalize(a: FloatArray): FloatArray {
        var x = floatArrayOf(a[0], a[3], a[6])
        var y = floatArrayOf(a[1], a[4], a[7])
        x = normalize(x)
        val d = x[0] * y[0] + x[1] * y[1] + x[2] * y[2]
        y = normalize(floatArrayOf(y[0] - d * x[0], y[1] - d * x[1], y[2] - d * x[2]))
        val z = floatArrayOf(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0])
        return floatArrayOf(x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2])
    }

    fun lerp(a: FloatArray, b: FloatArray, t: Float) = FloatArray(a.size) { a[it] + (b[it] - a[it]) * t }

    fun len(x: Float, y: Float, z: Float) = sqrt(x * x + y * y + z * z)

    fun normalize(v: FloatArray): FloatArray {
        val l = len(v[0], v[1], v[2]).coerceAtLeast(1e-8f)
        return floatArrayOf(v[0] / l, v[1] / l, v[2] / l)
    }

    fun angle2(x: Float, y: Float) = atan2(y, x)

    /** 角度の差を -π..π に収める */
    fun wrap(a: Float): Float {
        var v = a
        while (v > Math.PI) v -= (2 * Math.PI).toFloat()
        while (v < -Math.PI) v += (2 * Math.PI).toFloat()
        return v
    }
}
