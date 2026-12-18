package app.manabu.avatarcam

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.nio.ByteOrder

/**
 * 見本アバター（assets/sample.vrm）を使って、骨の動かし方を確かめる。
 * assets は tools/fetch_assets.sh が作る。無いときはテストを飛ばす。
 */
class RigTest {
    private val sampleFile = File("src/main/assets/sample.vrm")

    /** glTF のノードの親子と元の姿から、動かしたあとの世界の 4x4 を計算する（テスト用の小さな舞台） */
    class Nodes(json: JSONObject) {
        private val n = json.getJSONArray("nodes").length()
        val parent = IntArray(n) { -1 }
        val local = Array(n) { FloatArray(16) }
        val index = HashMap<String, Int>()

        init {
            val nodes = json.getJSONArray("nodes")
            for (i in 0 until n) {
                val o = nodes.getJSONObject(i)
                index[o.getString("name")] = i
                o.optJSONArray("children")?.let { c -> for (k in 0 until c.length()) parent[c.getInt(k)] = i }
                local[i] = trs(o)
            }
        }

        private fun arr(a: JSONArray?, def: FloatArray) = a?.let { FloatArray(it.length()) { k -> it.getDouble(k).toFloat() } } ?: def

        private fun trs(o: JSONObject): FloatArray {
            o.optJSONArray("matrix")?.let { return arr(it, FloatArray(16)) }
            val t = arr(o.optJSONArray("translation"), floatArrayOf(0f, 0f, 0f))
            val q = arr(o.optJSONArray("rotation"), floatArrayOf(0f, 0f, 0f, 1f))
            val s = arr(o.optJSONArray("scale"), floatArrayOf(1f, 1f, 1f))
            val (x, y, z, w) = q.toList()
            val r = floatArrayOf(
                1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
                2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
                2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
            )
            return Mat.compose(t, r, s)
        }

        fun world(i: Int, over: Map<Int, FloatArray> = emptyMap(), root: FloatArray? = null): FloatArray {
            val l = over[i] ?: local[i]
            val p = parent[i]
            val pw = if (p >= 0) world(p, over, root) else root
            return if (pw == null) l else mul4(pw, l)
        }
    }

    companion object {
        fun mul4(a: FloatArray, b: FloatArray): FloatArray {
            val o = FloatArray(16)
            for (c in 0 until 4) for (r in 0 until 4) {
                var s = 0f
                for (k in 0 until 4) s += a[k * 4 + r] * b[c * 4 + k]
                o[c * 4 + r] = s
            }
            return o
        }

        fun glbJson(model: VrmModel): JSONObject {
            val b = model.glb.duplicate().order(ByteOrder.LITTLE_ENDIAN)
            val len = b.getInt(12)
            val bytes = ByteArray(len)
            b.position(20); b.get(bytes)
            return JSONObject(String(bytes, Charsets.UTF_8))
        }
    }

    /** アバターと、ノードの舞台をまとめたもの */
    class Loaded(file: File) {
        val model = Vrm.parse(file.readBytes())
        val nodes = Nodes(glbJson(model))
        val rig: Rig

        init {
            val rest = HashMap<String, RestBone>()
            for ((name, node) in model.bones) {
                val i = nodes.index[node]!!
                val p = nodes.parent[i]
                rest[name] = RestBone(nodes.local[i], nodes.world(i), if (p >= 0) nodes.world(p) else null)
            }
            val (center, half) = bounds()
            rig = Rig(model.isVrm0, rest, center, half, model.expressions.keys)
        }

        /** 形全体を囲む箱（Filament の boundingBox と同じく、元の姿で）。中心と半分の大きさ */
        private fun bounds(): Pair<FloatArray, FloatArray> {
            val json = glbJson(model)
            val acc = json.getJSONArray("accessors")
            val lo = floatArrayOf(1e9f, 1e9f, 1e9f); val hi = floatArrayOf(-1e9f, -1e9f, -1e9f)
            val nodeArr = json.getJSONArray("nodes")
            for (i in 0 until nodeArr.length()) {
                val mesh = nodeArr.getJSONObject(i).optInt("mesh", -1)
                if (mesh < 0) continue
                val w = nodes.world(i)
                val prims = json.getJSONArray("meshes").getJSONObject(mesh).getJSONArray("primitives")
                for (k in 0 until prims.length()) {
                    val a = acc.getJSONObject(prims.getJSONObject(k).getJSONObject("attributes").getInt("POSITION"))
                    val mn = a.getJSONArray("min"); val mx = a.getJSONArray("max")
                    for (c in 0 until 8) {
                        val p = FloatArray(3) { d -> (if ((c shr d) and 1 == 0) mn else mx).getDouble(d).toFloat() }
                        for (d in 0 until 3) {
                            val v = w[d] * p[0] + w[4 + d] * p[1] + w[8 + d] * p[2] + w[12 + d]
                            lo[d] = minOf(lo[d], v); hi[d] = maxOf(hi[d], v)
                        }
                    }
                }
            }
            return FloatArray(3) { (lo[it] + hi[it]) / 2 } to FloatArray(3) { (hi[it] - lo[it]) / 2 }
        }

        fun posed(): Map<String, FloatArray> {
            val over = rig.boneTransforms().mapKeys { nodes.index[model.bones[it.key]]!! }
            val root = rig.rootTransform()
            return model.bones.mapValues { (_, node) -> nodes.world(nodes.index[node]!!, over, root) }
        }
    }

    private fun load(): Loaded {
        assumeTrue("assets/sample.vrm がありません（tools/fetch_assets.sh）", sampleFile.exists())
        return Loaded(sampleFile)
    }

    private fun tracking(rot: FloatArray? = null, left: ArmTrack? = null, right: ArmTrack? = null) = Tracking(
        0.75f,
        FaceTrack(0.1f, 0.3f, 0.3f, rot, mapOf("happy" to 1f, "blinkLeft" to 0.5f, "blinkRight" to 0.5f, "blink" to 0.5f)),
        BodyTrack(0.1f, -0.15f, left, right),
    )

    private fun pos(m: FloatArray) = floatArrayOf(m[12], m[13], m[14])

    @Test
    fun readsSampleAvatar() {
        val a = load()
        assertTrue(a.model.bones.keys.containsAll(listOf("head", "leftUpperArm", "rightLowerArm", "leftHand")))
        assertTrue(a.model.expressions.keys.containsAll(listOf("blink", "blinkLeft", "happy", "aa", "ou")))
        assertTrue(!a.model.isVrm0)
    }

    @Test
    fun headLandsOnTheFace() {
        val a = load()
        a.rig.target(tracking())
        val w = a.posed()
        val head = pos(w["head"]!!)
        // 頭の骨は頭の中心より下（首の付け根）にあり、左右は顔と同じ
        assertEquals(0.1f, head[0], 0.02f)
        assertTrue(head[1] < 0.3f)
        // 大きさ: 頭の幅 × size ≈ 1.3 × 顔の大きさ
        assertEquals(1.3f * 0.3f, a.rig.headWidth * a.rig.rootTransform().let { Mat.scaleOf(it)[0] }, 0.01f)
    }

    @Test
    fun armsFollowThePhoto() {
        val a = load()
        // 写真の左の腕を下へ、右の腕を上へ
        val down = ArmTrack(floatArrayOf(-0.2f, -1f).norm(), floatArrayOf(-0.1f, -1f).norm())
        val up = ArmTrack(floatArrayOf(0.8f, 0.6f).norm(), floatArrayOf(0.2f, 1f).norm())
        a.rig.target(tracking(left = down, right = up))
        val w = a.posed()
        val rUpper = pos(w["rightUpperArm"]!!); val rHand = pos(w["rightHand"]!!)
        val lUpper = pos(w["leftUpperArm"]!!); val lHand = pos(w["leftHand"]!!)
        // アバターの右腕は画面の左にあり、下がっている
        assertTrue(rUpper[0] < lUpper[0])
        assertTrue("右手が肩より下", rHand[1] < rUpper[1] - 0.05f)
        // アバターの左腕は上がっている
        assertTrue("左手が肩より上", lHand[1] > lUpper[1] + 0.05f)
        // 前腕の向きが写真と同じ（上向き）
        val lLower = pos(w["leftLowerArm"]!!)
        val dir = floatArrayOf(lHand[0] - lLower[0], lHand[1] - lLower[1]).norm()
        assertEquals(0.2f / Mat.len(0.2f, 1f, 0f), dir[0], 0.05f)
    }

    @Test
    fun headTurnsWithTheFace() {
        val a = load()
        // 顔が画面の右を向く（カメラから見て +X の方へ）
        a.rig.target(tracking(rot = Mat.rotY(0.5f)))
        val w = a.posed()
        val m = w["head"]!!
        val fwd = Mat.apply(Mat.rotationOf(m), floatArrayOf(0f, 0f, 1f))
        assertTrue("頭が右を向く: ${fwd.toList()}", fwd[0] > 0.35f)
    }

    @Test
    fun sideBlinkWinsOverBothEyes() {
        val a = load()
        a.rig.target(tracking())
        val e = a.rig.expressionWeights()
        assertEquals(0f, e["blink"]!!, 1e-6f)
        assertTrue(e["blinkLeft"]!! > 0.3f)
    }

    private fun FloatArray.norm(): FloatArray {
        val l = Mat.len(this[0], this[1], 0f)
        return floatArrayOf(this[0] / l, this[1] / l)
    }
}
