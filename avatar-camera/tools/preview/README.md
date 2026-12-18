# スマホなしで仕上がりを確かめる道具

アプリと同じ計算（`Track`・`Rig`・`PersonEraser`）に写真を通して、three.js で描きます。
描画エンジンはアプリ（Filament）と違うので、光の当たり方などは少し変わります。

```
cd avatar-camera/tools/preview
pip install mediapipe pillow                      # 写真の解析（パソコン版 MediaPipe）
python3 mp_fixture.py 写真.png photo.json ../../app/src/main/assets   # mirror を足すと左右反転して解析
AVATAR_FIXTURE=$PWD/photo.json gradle -p ../.. testDebugUnitTest --tests '*PreviewDumpTest*'
cp ../../app/src/main/assets/sample.vrm . && npm i three playwright
node shot.js out.png "composite.html?f=photo" 512 512   # 写真の大きさに合わせる。&erase=0&avatar=0 で元の写真
```
