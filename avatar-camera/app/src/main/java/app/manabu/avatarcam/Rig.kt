package app.manabu.avatarcam

import kotlin.math.PI
import kotlin.math.atan2

/** 骨1本の元の姿（4x4 列優先、アバター全体から見た座標） */
class RestBone(val local: FloatArray, val world: FloatArray, val parentWorld: FloatArray?)

/**
 * アバターの骨の動かし方。描画（Filament）にも Android にも頼らない計算だけ。
 *
 * 「正準の向き」: 前が +Z（カメラの方）、上が +Y、アバターの左が +X。
 * VRM 0.x は前が -Z なので、flip（Y 軸で 180 度）をはさんで扱う。
 *
 * 置き方: 舞台の点 = pos + size · Rz(tilt) · (正準の点 − 頭の中心)
 *  - 頭の中心を、写真の頭の中心に合わせる
 *  - 大きさは、写真の顔の大きさに合わせる
 *  - tilt は体の傾き（肩の真ん中から頭へ向かう線をそろえる）
 */
class Rig(
    isVrm0: Boolean,
    private val bones: Map<String, RestBone>,
    boxCenter: FloatArray,
    boxHalf: FloatArray,
    expressionNames: Set<String>,
) {
    private val flip = if (isVrm0) Mat.rotY(PI.toFloat()) else Mat.identity3()
    private val hasSideBlink = "blinkLeft" in expressionNames && "blinkRight" in expressionNames

    val headCenter: FloatArray
    val headWidth: Float
    private val shoulderMid: FloatArray?
    private val restUpperDir = HashMap<String, FloatArray>()
    private val restLowerDir = HashMap<String, FloatArray>()

    /** 大きさの調整（1 がふつう） */
    var sizeScale = 1f

    // いまの状態（なめらかに目標へ近づける）
    private var pos = floatArrayOf(0f, 0f)
    private var size = 0f
    private var tilt = 0f
    private var headRot = Mat.identity3()
    private val armDir = HashMap<String, FloatArray>()
    private val expr = HashMap<String, Float>()
    private var fresh = true

    init {
        val top = boxCenter[1] + boxHalf[1]
        val head = bones["head"]
        if (head != null) {
            val hp = canonPos(head.world)
            headCenter = floatArrayOf(hp[0], (hp[1] + top) / 2f, hp[2])
            headWidth = ((top - hp[1]) * 0.95f).coerceAtLeast(0.05f)
        } else {
            val height = boxHalf[1] * 2f
            val c = Mat.apply(flip, floatArrayOf(boxCenter[0], 0f, boxCenter[2]))
            headCenter = floatArrayOf(c[0], top - height * 0.12f, c[2])
            headWidth = (height * 0.18f).coerceAtLeast(0.05f)
        }
        val l = bones["leftUpperArm"]; val r = bones["rightUpperArm"]
        shoulderMid = if (l != null && r != null) {
            val a = canonPos(l.world); val b = canonPos(r.world)
            floatArrayOf((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)
        } else null
        for (side in SIDES) {
            val ua = bones[side + "UpperArm"] ?: continue
            val la = bones[side + "LowerArm"] ?: continue
            val up = sub(canonPos(la.world), canonPos(ua.world))
            restUpperDir[side] = up
            restLowerDir[side] = bones[side + "Hand"]?.let { sub(canonPos(it.world), canonPos(la.world)) } ?: up
        }
        for (side in SIDES) armDir[side] = defaultArm(side)
    }

    private fun canonPos(m4: FloatArray) = Mat.apply(flip, Mat.translationOf(m4))
    private fun sub(a: FloatArray, b: FloatArray) = floatArrayOf(a[0] - b[0], a[1] - b[1], a[2] - b[2])

    /** 腕を下ろした向き（上腕・前腕の 2 次元の向き） */
    private fun defaultArm(side: String) =
        if (side == "left") floatArrayOf(0.35f, -1f, 0.3f, -1f) else floatArrayOf(-0.35f, -1f, -0.3f, -1f)

    /** 見失ったあとは、次に見つけたときにすぐ追いつく */
    fun reset() { fresh = true }

    /** 新しい解析結果へ、なめらかに近づける。顔がないときは何もしない */
    fun target(t: Tracking) {
        val f = t.face ?: return
        var wantTilt = 0f
        val body = t.body
        if (body != null && shoulderMid != null) {
            val want = atan2(f.cy - body.neckY, f.cx - body.neckX)
            val rest = atan2(headCenter[1] - shoulderMid[1], headCenter[0] - shoulderMid[0])
            wantTilt = Mat.wrap(want - rest).coerceIn(-0.6f, 0.6f)
        }
        val wantSize = sizeScale * 1.3f * f.size / headWidth
        val k = if (fresh) 1f else 0.55f
        pos = floatArrayOf(pos[0] + (f.cx - pos[0]) * k, pos[1] + (f.cy - pos[1]) * k)
        size += (wantSize - size) * (if (fresh) 1f else 0.35f)
        tilt += Mat.wrap(wantTilt - tilt) * (if (fresh) 1f else 0.4f)
        f.rot?.let { headRot = Mat.orthonormalize(Mat.lerp(headRot, it, if (fresh) 1f else 0.6f)) }

        // 画面の左に写る腕は、こちらを向いたアバターの右腕
        arm("right", body?.screenLeft)
        arm("left", body?.screenRight)

        for ((name, v) in f.expressions) {
            val speed = if (fresh || name.startsWith("blink")) 0.8f else 0.5f
            val cur = expr[name] ?: 0f
            expr[name] = cur + (v - cur) * speed
        }
        fresh = false
    }

    private fun arm(side: String, track: ArmTrack?) {
        val want = if (track == null) defaultArm(side) else {
            // 舞台の向き → アバターの向き（体の傾きの分を戻す）
            val r = Mat.rotZ(-tilt)
            val u = Mat.apply(r, floatArrayOf(track.upper[0], track.upper[1], 0f))
            val lo = track.lower?.let { Mat.apply(r, floatArrayOf(it[0], it[1], 0f)) } ?: u
            floatArrayOf(u[0], u[1], lo[0], lo[1])
        }
        armDir[side] = Mat.lerp(armDir[side]!!, want, if (fresh) 1f else 0.5f)
    }

    /** まだ一度も顔を見ていないときは false */
    val ready get() = size > 0f

    /** アバター全体（いちばん上の親）の 4x4 */
    fun rootTransform(): FloatArray {
        val rz = Mat.rotZ(tilt)
        val lin = Mat.scale(Mat.mul(rz, flip), size)
        val hc = Mat.apply(Mat.scale(rz, size), headCenter)
        return Mat.affine(lin, floatArrayOf(pos[0] - hc[0], pos[1] - hc[1], -hc[2]))
    }

    /** 動かす骨と、その新しいローカルの 4x4 */
    fun boneTransforms(): Map<String, FloatArray> {
        val out = HashMap<String, FloatArray>()
        // 頭: カメラから見た顔の向きそのまま（体の傾きの分は戻す）
        bones["head"]?.let { out["head"] = drive(it, Mat.mul(Mat.rotZ(-tilt), headRot), Mat.identity3()) }
        for (side in SIDES) {
            val ua = bones[side + "UpperArm"] ?: continue
            val la = bones[side + "LowerArm"] ?: continue
            val d = armDir[side] ?: continue
            val ru = restUpperDir[side]!!; val rl = restLowerDir[side]!!
            val du = Mat.rotZ(Mat.wrap(atan2(d[1], d[0]) - atan2(ru[1], ru[0])))
            val dl = Mat.rotZ(Mat.wrap(atan2(d[3], d[2]) - atan2(rl[1], rl[0])))
            out[side + "UpperArm"] = drive(ua, du, Mat.identity3())
            out[side + "LowerArm"] = drive(la, dl, du)
        }
        return out
    }

    /** 表情の重み（VRM 1.0 の名前 → 0..1） */
    fun expressionWeights(): Map<String, Float> {
        val out = HashMap(expr)
        if (hasSideBlink) out["blink"] = 0f // 左右別があるなら、両目用は使わない（二重にならないように）
        return out
    }

    /**
     * 骨をまわす。delta はアバター全体から見た回転（正準の向き）、
     * parentDelta はその骨の親がすでに受けている回転。
     * 新しいローカルの回転 = 親の元の回転⁻¹ · 親の回転⁻¹ · 回転 · 元の回転
     */
    private fun drive(b: RestBone, delta: FloatArray, parentDelta: FloatArray): FloatArray {
        val ft = Mat.transpose(flip)
        val d = Mat.mul(ft, delta, flip)
        val pd = Mat.mul(ft, parentDelta, flip)
        val parentRot = b.parentWorld?.let { Mat.rotationOf(it) } ?: Mat.identity3()
        val local = Mat.mul(Mat.transpose(parentRot), Mat.transpose(pd), d, Mat.rotationOf(b.world))
        return Mat.compose(Mat.translationOf(b.local), local, Mat.scaleOf(b.local))
    }

    companion object {
        val SIDES = listOf("left", "right")
    }
}
