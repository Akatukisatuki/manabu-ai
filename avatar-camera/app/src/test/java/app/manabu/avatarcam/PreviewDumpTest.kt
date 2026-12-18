package app.manabu.avatarcam

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File

/**
 * 手元の確認用（ふだんは飛ばす）。環境変数 AVATAR_FIXTURE に、写真を MediaPipe で解析した JSON を渡すと、
 * アプリと同じ計算（Track・Rig・PersonEraser）を通して、アバターの姿勢と人を消した画像を
 * 同じ名前の .out.json に書き出す。three.js などで描けば、アプリの仕上がりに近い絵が見られる。
 */
class PreviewDumpTest {
    @Test
    fun dump() {
        val path = System.getenv("AVATAR_FIXTURE") ?: ""
        assumeTrue(path.isNotEmpty() && File(path).exists())
        val fx = JSONObject(File(path).readText())
        val w = fx.getInt("w"); val h = fx.getInt("h")
        val aspect = w.toFloat() / h
        fun floats(a: JSONArray) = FloatArray(a.length()) { a.getDouble(it).toFloat() }

        val face = fx.optJSONObject("face")?.let { f ->
            val shapes = HashMap<String, Float>()
            val s = f.getJSONObject("shapes")
            s.keys().forEach { shapes[it] = s.getDouble(it).toFloat() }
            Track.face(floats(f.getJSONArray("xs")), floats(f.getJSONArray("ys")), aspect, floats(f.getJSONArray("matrix_rowmajor")), shapes)
        }
        val body = fx.optJSONObject("pose")?.let { p ->
            Track.body(floats(p.getJSONArray("xs")), floats(p.getJSONArray("ys")), floats(p.getJSONArray("vis")), aspect)
        }
        val loaded = RigTest.Loaded(File("src/main/assets/sample.vrm"))
        val t = Tracking(aspect, face, body)
        loaded.rig.target(t)

        val out = JSONObject()
        out.put("aspect", aspect.toDouble())
        out.put("root", JSONArray(loaded.rig.rootTransform().map { it.toDouble() }))
        val bones = JSONObject()
        for ((name, m) in loaded.rig.boneTransforms()) bones.put(name, JSONArray(m.map { it.toDouble() }))
        out.put("bones", bones)
        val ex = JSONObject()
        for ((k, v) in loaded.rig.expressionWeights()) ex.put(k, v.toDouble())
        out.put("expressions", ex)
        face?.let { out.put("face", JSONObject().put("cx", it.cx.toDouble()).put("cy", it.cy.toDouble()).put("size", it.size.toDouble())) }
        body?.let { b ->
            out.put("body", JSONObject().put("neckX", b.neckX.toDouble()).put("neckY", b.neckY.toDouble())
                .put("left", b.screenLeft != null).put("right", b.screenRight != null))
        }

        val small = fx.getJSONObject("small")
        val sw = small.getInt("w"); val sh = small.getInt("h")
        val pxA = small.getJSONArray("px")
        val px = IntArray(pxA.length()) { pxA.getInt(it) }
        val erased = PersonEraser().erase(px, floats(small.getJSONArray("mask")), sw, sh)
        out.put("erased", JSONObject().put("w", sw).put("h", sh).put("px", JSONArray(erased.toList())))
        File(path.replace(".json", ".out.json")).writeText(out.toString())
    }
}
