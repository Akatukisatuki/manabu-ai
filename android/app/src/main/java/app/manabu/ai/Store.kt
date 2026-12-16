package app.manabu.ai

import android.content.Context
import android.net.Uri
import androidx.documentfile.provider.DocumentFile
import java.io.File

/** 記憶の保存（アプリ専用のファイル）と、自分で選んだフォルダへのバックアップ */
object Store {
    private fun dir(ctx: Context) = File(ctx.filesDir, "kv").apply { mkdirs() }
    private fun file(ctx: Context, key: String) = File(dir(ctx), key.replace(Regex("[^A-Za-z0-9._-]"), "_") + ".json")

    @Synchronized fun get(ctx: Context, key: String): String? = file(ctx, key).takeIf { it.exists() }?.readText()

    /** いったん別名で書いてから置き換えるので、書き込み中に落ちても前の中身が残る */
    @Synchronized fun set(ctx: Context, key: String, value: String) {
        val target = file(ctx, key)
        val tmp = File(target.path + ".tmp")
        tmp.writeText(value)
        if (!tmp.renameTo(target)) { target.delete(); tmp.renameTo(target) }
    }

    // ---------- バックアップ ----------
    private const val MAIN = "manabu-ai-backup.json"
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("backup", Context.MODE_PRIVATE)
    fun folderUri(ctx: Context): Uri? = prefs(ctx).getString("uri", null)?.let(Uri::parse)
    fun setFolder(ctx: Context, uri: Uri) = prefs(ctx).edit().putString("uri", uri.toString()).apply()
    private fun tree(ctx: Context): DocumentFile? = folderUri(ctx)?.let { DocumentFile.fromTreeUri(ctx, it) }?.takeIf { it.canWrite() }
    fun folderName(ctx: Context): String = try { tree(ctx)?.name ?: "" } catch (_: Exception) { "" }

    private fun writeFile(ctx: Context, t: DocumentFile, name: String, text: String) {
        val doc = t.findFile(name) ?: t.createFile("application/json", name) ?: throw Exception("ファイルを作れませんでした")
        ctx.contentResolver.openOutputStream(doc.uri, "wt")!!.use { it.write(text.toByteArray()) }
    }

    /** いつもの1つと、月ごとの1つ（その月のあいだは上書き）を書く。うまくいけば "" を返す */
    @Synchronized fun writeBackup(ctx: Context, text: String, month: String): String = try {
        val t = tree(ctx) ?: throw Exception("保存先に書き込めません。保存先を選び直してください")
        writeFile(ctx, t, MAIN, text)
        if (Regex("^\\d{4}-\\d{2}$").matches(month)) writeFile(ctx, t, "manabu-ai-backup-$month.json", text)
        ""
    } catch (e: Exception) { e.message ?: e.toString() }

    /** いつもの1つを読む。なければ月ごとの中でいちばん新しいもの */
    @Synchronized fun readBackup(ctx: Context): String = try {
        val t = tree(ctx)
        val doc = t?.findFile(MAIN) ?: t?.listFiles()?.filter { (it.name ?: "").matches(Regex("manabu-ai-backup-\\d{4}-\\d{2}\\.json")) }?.maxByOrNull { it.name ?: "" }
        doc?.let { d -> ctx.contentResolver.openInputStream(d.uri)?.use { it.readBytes().toString(Charsets.UTF_8) } } ?: ""
    } catch (_: Exception) { "" }
}
