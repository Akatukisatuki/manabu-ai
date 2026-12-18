#!/usr/bin/env bash
# アプリに入れる解析モデル（MediaPipe）と見本アバターを assets に用意する。
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/../app/src/main/assets"
mkdir -p "$out"
base=https://storage.googleapis.com/mediapipe-models
fetch() {
  if [ ! -s "$out/$2" ]; then
    curl -fsSL --retry 4 -o "$out/$2.part" "$base/$1" && mv "$out/$2.part" "$out/$2"
  fi
}
fetch face_landmarker/face_landmarker/float16/latest/face_landmarker.task face_landmarker.task
fetch pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task pose_landmarker_lite.task
fetch image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite selfie_segmenter.tflite
python3 "$here/make_sample_avatar.py" "$out/sample.vrm"
ls -la "$out"
