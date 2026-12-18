package app.manabu.avatarcam

import android.view.Choreographer
import android.view.Surface
import android.view.TextureView
import com.google.android.filament.Camera
import com.google.android.filament.Engine
import com.google.android.filament.EntityManager
import com.google.android.filament.Filament
import com.google.android.filament.IndirectLight
import com.google.android.filament.LightManager
import com.google.android.filament.Renderer
import com.google.android.filament.Scene
import com.google.android.filament.SwapChain
import com.google.android.filament.View
import com.google.android.filament.Viewport
import com.google.android.filament.android.UiHelper
import com.google.android.filament.gltfio.AssetLoader
import com.google.android.filament.gltfio.FilamentAsset
import com.google.android.filament.gltfio.Gltfio
import com.google.android.filament.gltfio.ResourceLoader
import com.google.android.filament.gltfio.UbershaderProvider

/**
 * 3D アバターを、透明な背景の TextureView に描く。
 * 舞台の座標（FrameProcessor.kt の説明を参照）をそのまま正射影で映すので、
 * 顔の位置に置けば、写真の顔の位置にアバターが重なる。
 *
 * アバターの「正準の向き」: 前が +Z（カメラの方）、上が +Y、アバターの左が +X。
 * VRM 0.x は前が -Z なので、読み込むときに 180 度まわして扱う。
 */
class AvatarRenderer(private val textureView: TextureView) : Choreographer.FrameCallback {
    companion object {
        init {
            Gltfio.init()
            Filament.init()
        }
    }

    private val engine = Engine.create(Engine.Backend.OPENGL)
    private val renderer: Renderer = engine.createRenderer()
    private val scene: Scene = engine.createScene()
    private val view: View = engine.createView()
    private val cameraEntity = EntityManager.get().create()
    private val camera: Camera = engine.createCamera(cameraEntity)
    private val sun = EntityManager.get().create()
    private val indirect: IndirectLight
    private val uiHelper = UiHelper(UiHelper.ContextErrorPolicy.DONT_CHECK)
    private var swapChain: SwapChain? = null
    private val choreographer = Choreographer.getInstance()
    private val materials = UbershaderProvider(engine)
    private val assetLoader = AssetLoader(engine, materials, EntityManager.get())
    private val resourceLoader = ResourceLoader(engine, true)

    private var avatar: Avatar? = null
    private var aspect = 0.75f
    private var running = false

    /** 大きさの調整（1 がふつう） */
    var sizeScale = 1f
        set(v) { field = v; avatar?.rig?.sizeScale = v }

    /** 見せるかどうか（顔が見つからないときなどは隠す） */
    var visible = false
        set(v) {
            if (field == v) return
            field = v
            avatar?.let { if (v) scene.addEntities(it.asset.entities) else scene.removeEntities(it.asset.entities) }
        }

    init {
        view.scene = scene
        view.camera = camera
        view.blendMode = View.BlendMode.TRANSLUCENT
        view.multiSampleAntiAliasingOptions = View.MultiSampleAntiAliasingOptions().apply { enabled = true; sampleCount = 4 }
        renderer.clearOptions = Renderer.ClearOptions().apply {
            clear = true
            clearColor = doubleArrayOf(0.0, 0.0, 0.0, 0.0)
        }
        LightManager.Builder(LightManager.Type.SUN)
            .color(1f, 0.98f, 0.95f)
            .intensity(70_000f)
            .direction(0.35f, -0.55f, -0.75f)
            .castShadows(false)
            .build(engine, sun)
        scene.addEntity(sun)
        indirect = IndirectLight.Builder().irradiance(1, floatArrayOf(1f, 1f, 1f)).intensity(20_000f).build(engine)
        scene.indirectLight = indirect

        uiHelper.isOpaque = false
        uiHelper.renderCallback = object : UiHelper.RendererCallback {
            override fun onNativeWindowChanged(surface: Surface) {
                swapChain?.let { engine.destroySwapChain(it) }
                swapChain = engine.createSwapChain(surface, uiHelper.swapChainFlags)
            }

            override fun onDetachedFromSurface() {
                swapChain?.let {
                    engine.destroySwapChain(it)
                    engine.flushAndWait()
                }
                swapChain = null
            }

            override fun onResized(width: Int, height: Int) {
                view.viewport = Viewport(0, 0, width, height)
                if (height > 0) aspect = width.toFloat() / height
                updateProjection()
            }
        }
        uiHelper.attachTo(textureView)
        textureView.isOpaque = false
        updateProjection()
    }

    private fun updateProjection() {
        val a = aspect.toDouble()
        camera.setProjection(Camera.Projection.ORTHO, -a, a, -1.0, 1.0, 0.1, 100.0)
        camera.lookAt(0.0, 0.0, 10.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0)
    }

    fun start() {
        if (!running) { running = true; choreographer.postFrameCallback(this) }
    }

    fun stop() {
        running = false
        choreographer.removeFrameCallback(this)
    }

    override fun doFrame(frameTimeNanos: Long) {
        if (!running) return
        choreographer.postFrameCallback(this)
        avatar?.apply()
        val sc = swapChain ?: return
        if (uiHelper.isReadyToRender && renderer.beginFrame(sc, frameTimeNanos)) {
            renderer.render(view)
            renderer.endFrame()
        }
    }

    /** アバターを差し替える。失敗したら例外を投げ、前のアバターはそのまま残る */
    fun load(model: VrmModel) {
        val asset = assetLoader.createAsset(model.glb) ?: throw IllegalArgumentException("3D モデルとして読めませんでした")
        try {
            resourceLoader.loadResources(asset)
            asset.releaseSourceData()
            val next = Avatar(asset, model)
            avatar?.let { old ->
                scene.removeEntities(old.asset.entities)
                assetLoader.destroyAsset(old.asset)
            }
            avatar = next
            if (visible) scene.addEntities(asset.entities)
        } catch (e: Throwable) {
            assetLoader.destroyAsset(asset)
            throw e
        }
    }

    fun destroy() {
        stop()
        uiHelper.detach()
        avatar?.let { assetLoader.destroyAsset(it.asset) }
        avatar = null
        resourceLoader.destroy()
        assetLoader.destroy()
        materials.destroyMaterials()
        materials.destroy()
        engine.destroyIndirectLight(indirect)
        engine.destroyEntity(sun)
        engine.destroyRenderer(renderer)
        engine.destroyView(view)
        engine.destroyScene(scene)
        engine.destroyCameraComponent(cameraEntity)
        EntityManager.get().destroy(cameraEntity)
        EntityManager.get().destroy(sun)
        engine.destroy()
    }

    // ------------------------------------------------------------------ アバター1体ぶん

    private inner class Avatar(val asset: FilamentAsset, model: VrmModel) {
        private val tm = engine.transformManager
        private val rm = engine.renderableManager
        private val boneInst = HashMap<String, Int>()
        val rig: Rig

        // 表情: 描画の単位（renderable）ごとのモーフの重み
        private val morphs = HashMap<Int, FloatArray>()
        private val binds = HashMap<String, List<Pair<Int, MorphBind>>>()

        init {
            for (r in asset.renderableEntities) rm.getInstance(r).let { if (it != 0) rm.setCulling(it, false) }
            val rest = HashMap<String, RestBone>()
            for ((name, node) in model.bones) {
                val e = asset.getFirstEntityByName(node)
                if (e == 0) continue
                val inst = tm.getInstance(e)
                val parent = tm.getParent(inst)
                rest[name] = RestBone(
                    tm.getTransform(inst, FloatArray(16)),
                    tm.getWorldTransform(inst, FloatArray(16)),
                    if (parent == 0) null else tm.getWorldTransform(tm.getInstance(parent), FloatArray(16)),
                )
                boneInst[name] = inst
            }
            val box = asset.boundingBox
            rig = Rig(model.isVrm0, rest, box.center, box.halfExtent, model.expressions.keys)
            rig.sizeScale = sizeScale
            for ((name, list) in model.expressions) {
                val resolved = ArrayList<Pair<Int, MorphBind>>()
                for (b in list) {
                    val e = asset.getFirstEntityByName(b.nodeName)
                    if (e == 0) continue
                    val ri = rm.getInstance(e)
                    if (ri == 0) continue
                    val count = rm.getMorphTargetCount(ri)
                    if (b.morphIndex !in 0 until count) continue
                    morphs.getOrPut(ri) { FloatArray(count) }
                    resolved.add(ri to b)
                }
                if (resolved.isNotEmpty()) binds[name] = resolved
            }
        }

        /** いまの状態を、骨と表情に書き込む */
        fun apply() {
            if (!rig.ready) return
            tm.setTransform(tm.getInstance(asset.root), rig.rootTransform())
            for ((name, m) in rig.boneTransforms()) boneInst[name]?.let { tm.setTransform(it, m) }
            asset.instance.animator.updateBoneMatrices()

            for (w in morphs.values) w.fill(0f)
            for ((name, v) in rig.expressionWeights()) {
                if (v <= 0.001f) continue
                binds[name]?.forEach { (ri, b) -> morphs[ri]!![b.morphIndex] += v * b.weight }
            }
            for ((ri, w) in morphs) {
                for (i in w.indices) w[i] = w[i].coerceIn(0f, 1f)
                rm.setMorphWeights(ri, w, 0)
            }
        }
    }

    /** 新しい解析結果をアバターに伝える（なめらかに追いかける） */
    fun update(t: Tracking) {
        avatar?.rig?.target(t)
    }

    /** 見失ったあとは、次に見つけたときにすぐ追いつく */
    fun resetSmoothing() {
        avatar?.rig?.reset()
    }
}
