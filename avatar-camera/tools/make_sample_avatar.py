#!/usr/bin/env python3
"""見本アバター（ちびキャラ）を VRM 1.0 形式で作る。

外部のモデルを使わず、球や回転体を組み合わせて形を作るので、ライセンスの心配がない。
骨は VRM の humanoid の名前どおりに並べ、表情（まばたき・口の開き・笑顔）はモーフで作る。
アプリはこのファイルも、ユーザーが読み込む VRM も、同じ仕組みで動かす。

使い方: python3 make_sample_avatar.py 出力先.vrm
標準ライブラリだけで動く。
"""
import json
import math
import struct
import sys

# ---------------------------------------------------------------- 形を作る道具


class Mesh:
    def __init__(self):
        self.pos = []
        self.nrm = []
        self.idx = []

    def add(self, other):
        base = len(self.pos)
        self.pos += other.pos
        self.nrm += other.nrm
        self.idx += [i + base for i in other.idx]
        return self


def norm(v):
    l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) or 1.0
    return (v[0] / l, v[1] / l, v[2] / l)


def sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def smooth_normals(m):
    acc = [[0.0, 0.0, 0.0] for _ in m.pos]
    for t in range(0, len(m.idx), 3):
        a, b, c = m.idx[t], m.idx[t + 1], m.idx[t + 2]
        n = cross(sub(m.pos[b], m.pos[a]), sub(m.pos[c], m.pos[a]))
        for i in (a, b, c):
            acc[i][0] += n[0]
            acc[i][1] += n[1]
            acc[i][2] += n[2]
    m.nrm = [norm(v) for v in acc]
    return m


def grid(rows, cols, fn, closed_u=True):
    """fn(i/rows, j/cols) -> 位置。rows×cols の格子をつなぐ。外側から見て反時計回りになる向き。"""
    m = Mesh()
    cu = cols if closed_u else cols + 1
    for i in range(rows + 1):
        for j in range(cu):
            m.pos.append(fn(i / rows, j / cols))
    for i in range(rows):
        for j in range(cols):
            j2 = (j + 1) % cu if closed_u else j + 1
            a = i * cu + j
            b = i * cu + j2
            c = (i + 1) * cu + j
            d = (i + 1) * cu + j2
            m.idx += [a, b, c, b, d, c]
    return m


def lathe(profile, seg=32, depth=1.0, keep=None):
    """profile: 下から上へ (y, 半径)。Y 軸のまわりに回して作る。depth で前後の厚みを変える。"""
    rows = len(profile) - 1

    def fn(u, v):
        k = round(u * rows)
        y, r = profile[k]
        a = v * 2 * math.pi
        return (r * math.sin(a), y, r * depth * math.cos(a))

    m = grid(rows, seg, fn)
    return smooth_normals(m)


def ellipsoid(center, radii, seg=32, rings=20):
    cx, cy, cz = center
    rx, ry, rz = radii

    def fn(u, v):
        th = math.pi * (u - 0.5)  # -90°（下）→ 90°（上）
        a = v * 2 * math.pi
        return (cx + rx * math.cos(th) * math.sin(a), cy + ry * math.sin(th), cz + rz * math.cos(th) * math.cos(a))

    return smooth_normals(grid(rings, seg, fn))


def capsule_profile(y0, y1, r0, r1, n=8):
    pts = []
    for k in range(n + 1):
        a = -math.pi / 2 + (math.pi / 2) * k / n
        pts.append((y0 + r0 * math.sin(a), r0 * math.cos(a)))
    for k in range(n + 1):
        a = (math.pi / 2) * k / n
        pts.append((y1 + r1 * math.sin(a), r1 * math.cos(a)))
    return pts


def transform(m, fn):
    m.pos = [fn(p) for p in m.pos]
    return smooth_normals(m)


def sphere_part(center, radius, keep, seg=48, rings=32):
    """球のうち keep(相対位置) が真になる部分だけを残す（髪の毛など）。"""
    cx, cy, cz = center

    def fn(u, v):
        th = math.pi * (u - 0.5)
        a = v * 2 * math.pi
        return (cx + radius * math.cos(th) * math.sin(a), cy + radius * math.sin(th), cz + radius * math.cos(th) * math.cos(a))

    g = grid(rings, seg, fn)
    m = Mesh()
    m.pos = g.pos
    for t in range(0, len(g.idx), 3):
        tri = g.idx[t:t + 3]
        c = [sum(g.pos[i][k] for i in tri) / 3 - (cx, cy, cz)[k] for k in range(3)]
        if keep(c):
            m.idx += tri
    m.nrm = [norm(sub(p, center)) for p in m.pos]
    return m


# ---------------------------------------------------------------- 顔に貼るもの（目・口・ほっぺ）

HEAD_C = (0.0, 0.185, 0.0)  # head の骨から見た頭の中心
HEAD_R = 0.2
RING = 40


def on_head(x, y, lift):
    r = HEAD_R + lift
    z = math.sqrt(max(r * r - x * x - y * y, 1e-6))
    return (HEAD_C[0] + x, HEAD_C[1] + y, HEAD_C[2] + z)


def decal(shape, lift):
    """shape(θ) -> 頭の中心から見た (x, y)。中心と輪をつないで、頭の表面に沿わせる。"""
    pts = [shape(2 * math.pi * k / RING) for k in range(RING)]
    cx = sum(p[0] for p in pts) / RING
    cy = sum(p[1] for p in pts) / RING
    m = Mesh()
    m.pos.append(on_head(cx, cy, lift))
    for x, y in pts:
        m.pos.append(on_head(x, y, lift))
    for k in range(RING):
        m.idx += [0, 1 + k, 1 + (k + 1) % RING]
    m.nrm = [norm(sub(p, HEAD_C)) for p in m.pos]
    return m


def eye_shapes(side):
    ex, ey, rx, ry = 0.072 * side, -0.02, 0.026, 0.038

    def base(t):
        return (ex + rx * math.cos(t), ey + ry * math.sin(t))

    def blink(t):  # 閉じた目は下まぶたのあたりの細い線
        x = rx * 1.15 * math.cos(t)
        return (ex + x, ey - 0.018 + 0.006 * (1 - (x / (rx * 1.15)) ** 2) + 0.003 * math.sin(t))

    def happy(t):  # 笑った目「∩」
        x = rx * 1.15 * math.cos(t)
        return (ex + x, ey - 0.006 + 0.018 * (1 - (x / (rx * 1.15)) ** 2) + 0.004 * math.sin(t))

    hx, hy, hr = ex + 0.009 * side, ey + 0.014, 0.0095

    def hl_base(t):
        return (hx + hr * math.cos(t), hy + hr * math.sin(t))

    def hl_gone(t):  # 光は目を閉じると消える
        return (hx, hy - 0.008)

    return (base, blink, happy), (hl_base, hl_gone, hl_gone)


def mouth_shapes():
    my, w = -0.098, 0.022

    def base(t):  # 小さい「ω」寄りのほほえみ
        x = w * math.cos(t)
        return (x, my + 0.007 * (x / w) ** 2 + 0.0028 * math.sin(t))

    def aa(t):  # 「あ」大きく開いた口
        return (0.024 * math.cos(t), my - 0.012 + 0.026 * math.sin(t))

    def ou(t):  # 「う」すぼめた口
        return (0.011 * math.cos(t), my - 0.002 + 0.012 * math.sin(t))

    def happy(t):  # にっこり（D の形）
        x = 0.034 * math.cos(t)
        s = math.sin(t)
        y = my + 0.008 + (0.002 * s if s > 0 else 0.026 * s)
        return (x, y)

    return base, aa, ou, happy


# ---------------------------------------------------------------- glTF に書き出す


class Gltf:
    def __init__(self):
        self.bin = bytearray()
        self.j = {
            "asset": {"version": "2.0", "generator": "manabu-ai avatar-camera sample avatar"},
            "scene": 0,
            "scenes": [{"nodes": []}],
            "nodes": [],
            "meshes": [],
            "materials": [],
            "accessors": [],
            "bufferViews": [],
            "buffers": [],
        }

    def view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        bv = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": len(data)}
        if target:
            bv["target"] = target
        self.bin += data
        self.j["bufferViews"].append(bv)
        return len(self.j["bufferViews"]) - 1

    def vec3(self, vs, target=34962):
        data = b"".join(struct.pack("<3f", *v) for v in vs)
        acc = {
            "bufferView": self.view(data, target),
            "componentType": 5126,
            "count": len(vs),
            "type": "VEC3",
            "min": [min(v[k] for v in vs) for k in range(3)],
            "max": [max(v[k] for v in vs) for k in range(3)],
        }
        self.j["accessors"].append(acc)
        return len(self.j["accessors"]) - 1

    def indices(self, idx):
        data = struct.pack("<%dH" % len(idx), *idx)
        self.j["accessors"].append({"bufferView": self.view(data, 34963), "componentType": 5123, "count": len(idx), "type": "SCALAR"})
        return len(self.j["accessors"]) - 1

    def material(self, name, rgb, rough=0.85, double=False):
        self.j["materials"].append({
            "name": name,
            "pbrMetallicRoughness": {"baseColorFactor": [rgb[0], rgb[1], rgb[2], 1.0], "metallicFactor": 0.0, "roughnessFactor": rough},
            "doubleSided": double,
        })
        return len(self.j["materials"]) - 1

    def mesh(self, name, prims, target_names=None):
        """prims: [(Mesh, 材質, [モーフ後の位置の並び...])]"""
        out = []
        for m, mat, targets in prims:
            p = {"attributes": {"POSITION": self.vec3(m.pos), "NORMAL": self.vec3(m.nrm)}, "indices": self.indices(m.idx), "material": mat}
            if targets:
                p["targets"] = [{"POSITION": self.vec3([sub(t[i], m.pos[i]) for i in range(len(m.pos))])} for t in targets]
            out.append(p)
        me = {"name": name, "primitives": out}
        if target_names:
            me["extras"] = {"targetNames": target_names}
            me["weights"] = [0.0] * len(target_names)
        self.j["meshes"].append(me)
        return len(self.j["meshes"]) - 1

    def node(self, name, t=(0, 0, 0), parent=None, mesh=None, scale=None):
        n = {"name": name, "translation": list(t)}
        if scale is not None:
            n["scale"] = list(scale)
        if mesh is not None:
            n["mesh"] = mesh
        self.j["nodes"].append(n)
        i = len(self.j["nodes"]) - 1
        if parent is None:
            self.j["scenes"][0]["nodes"].append(i)
        else:
            self.j["nodes"][parent].setdefault("children", []).append(i)
        return i

    def write(self, path):
        self.j["buffers"] = [{"byteLength": len(self.bin)}]
        js = json.dumps(self.j, separators=(",", ":")).encode()
        while len(js) % 4:
            js += b" "
        while len(self.bin) % 4:
            self.bin.append(0)
        total = 12 + 8 + len(js) + 8 + len(self.bin)
        with open(path, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, total))
            f.write(struct.pack("<I4s", len(js), b"JSON") + js)
            f.write(struct.pack("<I4s", len(self.bin), b"BIN\x00") + bytes(self.bin))


def decal_prim(shapes, lift):
    base = decal(shapes[0], lift)
    targets = [decal(s, lift).pos for s in shapes[1:]]
    return base, targets


def build(path):
    g = Gltf()
    skin = g.material("skin", (1.0, 0.80, 0.68))
    hair = g.material("hair", (0.30, 0.17, 0.11), 0.6, True)
    hoodie = g.material("hoodie", (0.16, 0.55, 0.62))
    pants = g.material("pants", (0.13, 0.16, 0.28))
    shoes = g.material("shoes", (0.95, 0.95, 0.93), 0.6)
    eye = g.material("eye", (0.10, 0.06, 0.05), 0.3)
    shine = g.material("shine", (1.0, 1.0, 1.0), 0.3)
    mouthc = g.material("mouth", (0.55, 0.16, 0.18), 0.5)
    cheek = g.material("cheek", (1.0, 0.55, 0.55), 0.9)

    # 骨（T ポーズ、向きはすべてそのまま。前は +Z、左は +X）。身長は約 1.55m、5.5 頭身くらい
    root = g.node("Root")
    hips = g.node("hips", (0, 0.85, 0), root)
    spine = g.node("spine", (0, 0.10, 0), hips)
    chest = g.node("chest", (0, 0.17, 0), spine)
    neck = g.node("neck", (0, 0.16, 0), chest)
    head = g.node("head", (0, 0.025, 0), neck)
    bones = {"hips": hips, "spine": spine, "chest": chest, "neck": neck, "head": head}
    for side, nm in ((1, "left"), (-1, "right")):
        ua = g.node(nm + "UpperArm", (0.15 * side, 0.105, 0), chest)
        la = g.node(nm + "LowerArm", (0.25 * side, 0, 0), ua)
        hd = g.node(nm + "Hand", (0.22 * side, 0, 0), la)
        ul = g.node(nm + "UpperLeg", (0.09 * side, -0.06, 0), hips)
        ll = g.node(nm + "LowerLeg", (0, -0.38, 0), ul)
        ft = g.node(nm + "Foot", (0, -0.36, 0), ll)
        bones.update({nm + "UpperArm": ua, nm + "LowerArm": la, nm + "Hand": hd, nm + "UpperLeg": ul, nm + "LowerLeg": ll, nm + "Foot": ft})
        # 腕（Y 軸の回転体を、X 軸の向きに倒す）
        rot = (lambda p, s=side: (p[1] * s, -p[0] * s, p[2]))
        upper = transform(lathe(capsule_profile(0.0, 0.25, 0.062, 0.05), 24), rot)
        lower = transform(lathe(capsule_profile(0.0, 0.21, 0.05, 0.042), 24), rot)
        hand = ellipsoid((0.045 * side, 0, 0.008), (0.055, 0.045, 0.032), 20, 14)
        g.node(nm + "UpperArmMesh", (0, 0, 0), ua, g.mesh(nm + "UpperArm", [(upper, hoodie, None)]))
        g.node(nm + "LowerArmMesh", (0, 0, 0), la, g.mesh(nm + "LowerArm", [(lower, hoodie, None)]))
        g.node(nm + "HandMesh", (0, 0, 0), hd, g.mesh(nm + "Hand", [(hand, skin, None)]))
        # 脚
        thigh = lathe(capsule_profile(-0.38, 0.0, 0.065, 0.08), 24)
        shin = lathe(capsule_profile(-0.36, 0.0, 0.052, 0.065), 24)
        shoe = ellipsoid((0, -0.045, 0.04), (0.06, 0.045, 0.11), 24, 14)
        g.node(nm + "UpperLegMesh", (0, 0, 0), ul, g.mesh(nm + "UpperLeg", [(thigh, pants, None)]))
        g.node(nm + "LowerLegMesh", (0, 0, 0), ll, g.mesh(nm + "LowerLeg", [(shin, pants, None)]))
        g.node(nm + "FootMesh", (0, 0, 0), ft, g.mesh(nm + "Foot", [(shoe, shoes, None)]))

    # 胴（パーカー）と腰（ズボン）。spine から見た高さで、肩は約 0.30
    torso = lathe([(-0.05, 0.0), (-0.05, 0.135), (0.02, 0.14), (0.12, 0.15), (0.22, 0.165), (0.27, 0.165),
                   (0.305, 0.14), (0.33, 0.085), (0.34, 0.0)], 40, 0.68)
    hipm = lathe([(-0.14, 0.0), (-0.14, 0.15), (-0.09, 0.16), (0.0, 0.15), (0.05, 0.14), (0.07, 0.0)], 40, 0.72)
    neckm = lathe([(0.0, 0.042), (0.11, 0.042)], 20)
    hood = ellipsoid((0, 0.33, -0.06), (0.12, 0.05, 0.07), 32, 16)
    g.node("TorsoMesh", (0, 0, 0), spine, g.mesh("Torso", [(torso, hoodie, None), (hood, hoodie, None)]))
    g.node("HipsMesh", (0, 0, 0), hips, g.mesh("Hips", [(hipm, pants, None)]))
    g.node("NeckMesh", (0, -0.04, 0), neck, g.mesh("Neck", [(neckm, skin, None)]))

    # 頭の形は半径 0.2 で作り、0.55 倍に縮めて付ける
    hg = g.node("HeadGeom", (0, 0, 0), head, scale=(0.55, 0.55, 0.55))

    # 頭
    headm = ellipsoid(HEAD_C, (HEAD_R, HEAD_R * 0.96, HEAD_R * 0.95), 48, 32)
    # 頭の球の前後を少しつぶしたので、顔に貼るものは前の面に合うように z を調整する
    def squash_pts(pts):
        return [(p[0], p[1], HEAD_C[2] + (p[2] - HEAD_C[2]) * 0.95) for p in pts]

    def squash(m):
        m.pos = squash_pts(m.pos)
        return m

    def fringe(x):  # 前髪のぎざぎざ
        return 0.055 + 0.022 * abs(math.sin(x * 32.0)) - 0.25 * x * x

    hairm = sphere_part((HEAD_C[0], HEAD_C[1] + 0.012, HEAD_C[2] - 0.006), HEAD_R + 0.016,
                        lambda c: (c[1] > fringe(c[0]) or c[2] < 0.035) and c[1] > -0.17 + 0.25 * max(c[2], 0.0), 64, 40)
    g.node("HeadMesh", (0, 0, 0), hg, g.mesh("Head", [(headm, skin, None)]))
    g.node("HairMesh", (0, 0, 0), hg, g.mesh("Hair", [(hairm, hair, None)]))

    # 目（左右別のメッシュ。モーフ: 0=blink 1=happy）
    eye_nodes = {}
    for side, nm in ((1, "Left"), (-1, "Right")):
        es, hs = eye_shapes(side)
        e_base, e_t = decal_prim(es, 0.002)
        h_base, h_t = decal_prim(hs, 0.004)
        for m in [e_base, h_base]:
            squash(m)
        e_t = [squash_pts(t) for t in e_t]
        h_t = [squash_pts(t) for t in h_t]
        mi = g.mesh("Eye" + nm, [(e_base, eye, e_t), (h_base, shine, h_t)], ["blink", "happy"])
        eye_nodes[nm] = g.node("Eye" + nm, (0, 0, 0), hg, mi)
    # 口（モーフ: 0=aa 1=ou 2=happy）
    ms = mouth_shapes()
    m_base, m_t = decal_prim(ms, 0.002)
    squash(m_base)
    m_t = [squash_pts(t) for t in m_t]
    mouth = g.node("Mouth", (0, 0, 0), hg, g.mesh("Mouth", [(m_base, mouthc, m_t)], ["aa", "ou", "happy"]))
    # ほっぺ
    ck = Mesh()
    for side in (1, -1):
        ck.add(squash(decal(lambda t, s=side: (0.112 * s + 0.024 * math.cos(t), -0.07 + 0.013 * math.sin(t)), 0.0015)))
    g.node("Cheeks", (0, 0, 0), hg, g.mesh("Cheeks", [(ck, cheek, None)]))

    # VRM 1.0 の情報（アプリは humanoid と expressions を読む）
    def bind(node, index):
        return {"node": node, "index": index, "weight": 1.0}

    g.j["extensionsUsed"] = ["VRMC_vrm"]
    g.j["extensions"] = {"VRMC_vrm": {
        "specVersion": "1.0",
        "meta": {
            "name": "Manabu sample avatar",
            "version": "1",
            "authors": ["manabu-ai"],
            "licenseUrl": "https://vrm.dev/licenses/1.0/",
            "avatarPermission": "everyone",
            "allowExcessivelyViolentUsage": False,
            "allowExcessivelySexualUsage": False,
            "commercialUsage": "corporation",
            "allowPoliticalOrReligiousUsage": True,
            "allowAntisocialOrHateUsage": False,
            "creditNotation": "unnecessary",
            "allowRedistribution": True,
            "modification": "allowModificationRedistribution",
        },
        "humanoid": {"humanBones": {k: {"node": v} for k, v in bones.items()}},
        "expressions": {"preset": {
            "blink": {"morphTargetBinds": [bind(eye_nodes["Left"], 0), bind(eye_nodes["Right"], 0)]},
            "blinkLeft": {"morphTargetBinds": [bind(eye_nodes["Left"], 0)]},
            "blinkRight": {"morphTargetBinds": [bind(eye_nodes["Right"], 0)]},
            "happy": {"morphTargetBinds": [bind(eye_nodes["Left"], 1), bind(eye_nodes["Right"], 1), bind(mouth, 2)]},
            "aa": {"morphTargetBinds": [bind(mouth, 0)]},
            "ou": {"morphTargetBinds": [bind(mouth, 1)]},
        }},
    }}
    g.write(path)


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 else "sample.vrm")
