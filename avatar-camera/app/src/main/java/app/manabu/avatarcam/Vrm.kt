package app.manabu.avatarcam

import org.json.JSONArray
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** 表情の1つの割り当て: どの部品（ノード）の何番目のモーフを、どれだけ動かすか */
class MorphBind(val nodeName: String, val morphIndex: Int, val weight: Float)

/**
 * 読み込んだ VRM（または普通の .glb）。
 * glb: Filament に渡す中身。ノードの名前は "n<番号>" に付け直してあり、番号から部品を確実に探せる。
 * bones: humanoid の骨の名前（VRM 1.0 の呼び方）→ ノードの名前
 * expressions: 表情の名前（VRM 1.0 の呼び方）→ 割り当て
 */
class VrmModel(
    val glb: ByteBuffer,
    val isVrm0: Boolean,
    val bones: Map<String, String>,
    val expressions: Map<String, List<MorphBind>>,
    val title: String,
)

object Vrm {
    private const val MAGIC = 0x46546C67 // "glTF"
    private const val JSON = 0x4E4F534A // "JSON"

    // VRM 0.x の表情の名前 → VRM 1.0 の名前
    private val vrm0Presets = mapOf(
        "a" to "aa", "i" to "ih", "u" to "ou", "e" to "ee", "o" to "oh",
        "blink" to "blink", "blink_l" to "blinkLeft", "blink_r" to "blinkRight",
        "joy" to "happy", "angry" to "angry", "sorrow" to "sad", "fun" to "relaxed",
        "surprised" to "surprised",
    )

    fun parse(bytes: ByteArray): VrmModel {
        val bb = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        require(bytes.size > 20 && bb.getInt(0) == MAGIC) { "glb / vrm のファイルではありません" }
        val jsonLen = bb.getInt(12)
        require(bb.getInt(16) == JSON && 20 + jsonLen <= bytes.size) { "ファイルの中身が読めません" }
        val json = JSONObject(String(bytes, 20, jsonLen, Charsets.UTF_8))
        val rest = 20 + jsonLen // ここから後ろ（BIN など）はそのまま使う

        val nodes = json.optJSONArray("nodes") ?: JSONArray()
        val meshToNodes = HashMap<Int, MutableList<String>>()
        for (i in 0 until nodes.length()) {
            val n = nodes.getJSONObject(i)
            n.put("name", "n$i")
            if (n.has("mesh")) meshToNodes.getOrPut(n.getInt("mesh")) { ArrayList() }.add("n$i")
        }

        val bones = HashMap<String, String>()
        val expressions = HashMap<String, MutableList<MorphBind>>()
        val exts = json.optJSONObject("extensions")
        val vrm1 = exts?.optJSONObject("VRMC_vrm")
        val vrm0 = exts?.optJSONObject("VRM")
        var title = ""
        when {
            vrm1 != null -> {
                title = vrm1.optJSONObject("meta")?.optString("name") ?: ""
                val hb = vrm1.optJSONObject("humanoid")?.optJSONObject("humanBones")
                hb?.keys()?.forEach { k -> hb.optJSONObject(k)?.let { if (it.has("node")) bones[k] = "n" + it.getInt("node") } }
                val ex = vrm1.optJSONObject("expressions")
                for (group in listOf("preset", "custom")) {
                    val g = ex?.optJSONObject(group) ?: continue
                    g.keys().forEach { name ->
                        val binds = g.optJSONObject(name)?.optJSONArray("morphTargetBinds") ?: return@forEach
                        val list = expressions.getOrPut(name) { ArrayList() }
                        for (j in 0 until binds.length()) {
                            val b = binds.getJSONObject(j)
                            list.add(MorphBind("n" + b.getInt("node"), b.getInt("index"), b.optDouble("weight", 1.0).toFloat()))
                        }
                    }
                }
            }
            vrm0 != null -> {
                title = vrm0.optJSONObject("meta")?.optString("title") ?: ""
                val hb = vrm0.optJSONObject("humanoid")?.optJSONArray("humanBones")
                if (hb != null) for (j in 0 until hb.length()) {
                    val b = hb.getJSONObject(j)
                    if (b.has("bone") && b.has("node") && b.getInt("node") >= 0) bones[b.getString("bone")] = "n" + b.getInt("node")
                }
                val groups = vrm0.optJSONObject("blendShapeMaster")?.optJSONArray("blendShapeGroups")
                if (groups != null) for (j in 0 until groups.length()) {
                    val g = groups.getJSONObject(j)
                    val preset = g.optString("presetName", "").lowercase()
                    val name = vrm0Presets[preset] ?: vrm0Presets[g.optString("name", "").lowercase()] ?: continue
                    val binds = g.optJSONArray("binds") ?: continue
                    val list = expressions.getOrPut(name) { ArrayList() }
                    for (k in 0 until binds.length()) {
                        val b = binds.getJSONObject(k)
                        val w = (b.optDouble("weight", 100.0) / 100.0).toFloat()
                        meshToNodes[b.optInt("mesh", -1)]?.forEach { list.add(MorphBind(it, b.getInt("index"), w)) }
                    }
                }
            }
        }

        // VRM 独自の拡張は Filament には不要。「必須」に書かれていたら外す
        json.optJSONArray("extensionsRequired")?.let { req ->
            val keep = JSONArray()
            for (i in 0 until req.length()) if (!req.getString(i).startsWith("VRM")) keep.put(req.getString(i))
            json.put("extensionsRequired", keep)
        }

        var js = json.toString().toByteArray(Charsets.UTF_8)
        if (js.size % 4 != 0) js += ByteArray(4 - js.size % 4) { 0x20 }
        val total = 12 + 8 + js.size + (bytes.size - rest)
        val out = ByteBuffer.allocateDirect(total).order(ByteOrder.LITTLE_ENDIAN)
        out.putInt(MAGIC).putInt(2).putInt(total)
        out.putInt(js.size).putInt(JSON).put(js)
        out.put(bytes, rest, bytes.size - rest)
        out.flip()
        return VrmModel(out, vrm0 != null && vrm1 == null, bones, expressions, title)
    }
}
