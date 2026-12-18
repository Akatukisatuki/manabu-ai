# アバターカメラ（Android アプリ）

カメラに写った自分を 3D アバターに置きかえて写真を撮るアプリです。解析はすべてスマホの中で行い、写真はどこにも送りません。

## しくみ

1. CameraX でカメラの映像を受け取る（前のカメラは鏡のように左右反転）
2. MediaPipe（端末内）で、顔の位置・向き・表情、肩と腕の向き、人物の輪郭を読み取る
3. 人物の所を、まわりの背景の色で塗りつぶす（`PersonEraser.kt`）
4. Filament で VRM アバターを透明な背景に描き、顔の位置に重ねる（`AvatarRenderer.kt`）
5. シャッターで、背景とアバターを1枚にして「写真」の `Pictures/AvatarCamera` に保存する

## アバター

- 最初から入っている見本アバターは `tools/make_sample_avatar.py` が形から作るもので、外部の素材は使っていません。
- 「アバター」ボタンから、自分の VRM（0.x / 1.0）を読み込めます。VRoid Studio などで作れます。
  動かすのは頭・腕・表情（まばたき・口の開き・笑顔・すぼめた口）です。

## 組み立て

GitHub Actions（`.github/workflows/avatar-camera.yml`）が組み立てます。手元で組み立てるときは:

```
bash avatar-camera/tools/fetch_assets.sh   # 解析モデルと見本アバターを assets に用意
gradle -p avatar-camera assembleDebug
```

スマホなしで仕上がりを確かめる方法は `tools/preview/README.md` にあります。
