# 写真を MediaPipe（パソコン版）で解析し、アプリと同じ材料を JSON にする
import json, sys
import numpy as np
import mediapipe as mp
from mediapipe.tasks.python import vision, BaseOptions
from PIL import Image

src, out, assets = sys.argv[1], sys.argv[2], sys.argv[3]
mirror = len(sys.argv) > 4 and sys.argv[4] == "mirror"
img = Image.open(src).convert("RGB")
if mirror: img = img.transpose(Image.FLIP_LEFT_RIGHT)
arr = np.asarray(img)
h, w = arr.shape[:2]
mpimg = mp.Image(image_format=mp.ImageFormat.SRGB, data=arr)

face = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
    base_options=BaseOptions(model_asset_path=assets + "/face_landmarker.task"),
    output_face_blendshapes=True, output_facial_transformation_matrixes=True, num_faces=1))
fr = face.detect(mpimg)
pose = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(
    base_options=BaseOptions(model_asset_path=assets + "/pose_landmarker_lite.task")))
pr = pose.detect(mpimg)
seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(
    base_options=BaseOptions(model_asset_path=assets + "/selfie_segmenter.tflite"),
    output_confidence_masks=True, output_category_mask=False))
sw = 192; sh = round(sw * h / w)
small = img.resize((sw, sh), Image.BILINEAR)
sarr = np.asarray(small)
sr = seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(sarr)))
masks = sr.confidence_masks
print("masks", len(masks), masks[-1].numpy_view().shape)
m = masks[-1].numpy_view().astype(float)

res = {"w": w, "h": h, "mirror": mirror}
if fr.face_landmarks:
    lms = fr.face_landmarks[0]
    res["face"] = {"xs": [l.x for l in lms], "ys": [l.y for l in lms],
                   "matrix_rowmajor": np.asarray(fr.facial_transformation_matrixes[0]).flatten().tolist(),
                   "shapes": {c.category_name: c.score for c in fr.face_blendshapes[0]}}
    print("matrix\n", np.round(np.asarray(fr.facial_transformation_matrixes[0]), 3))
if pr.pose_landmarks:
    lms = pr.pose_landmarks[0]
    res["pose"] = {"xs": [l.x for l in lms], "ys": [l.y for l in lms], "vis": [l.visibility for l in lms]}
    print("shoulders", [(round(lms[i].x,3), round(lms[i].y,3), round(lms[i].visibility,2)) for i in (11,12,13,14,15,16)])
res["small"] = {"w": sw, "h": sh,
                "px": [int((p[0] << 16) | (p[1] << 8) | p[2]) | -16777216 for p in sarr.reshape(-1, 3).astype(int)],
                "mask": m.flatten().tolist()}
img.save(out.replace(".json", ".png"))
json.dump(res, open(out, "w"))
print("ok", w, h, "face" in res, "pose" in res)
