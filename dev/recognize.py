import sys
import os
import json
import numpy as np
import cv2
import warnings

# Suppress warnings for cleaner output
warnings.filterwarnings("ignore")

def main():
    # If test mode, verify imports
    if len(sys.argv) > 1 and sys.argv[1] == '--test':
        try:
            import insightface
            import onnxruntime
            print("insightface and onnxruntime imported successfully!")
            sys.exit(0)
        except Exception as e:
            print(f"Error during import test: {str(e)}", file=sys.stderr)
            sys.exit(1)

    if len(sys.argv) < 3:
        print(json.dumps({"error": "Missing arguments. Usage: python3 recognize.py <ref_dir> <target_image_path>"}))
        return

    ref_dir = sys.argv[1]
    target_path = sys.argv[2]

    # Save original stdout and redirect to stderr to prevent library prints from polluting JSON output
    original_stdout = sys.stdout
    sys.stdout = sys.stderr

    try:
        from insightface.app import FaceAnalysis
        # Initialize FaceAnalysis with buffalo_s (MobileFaceNet, lightweight and fast)
        app = FaceAnalysis(name='buffalo_s', allowed_modules=['detection', 'recognition'])
        # ctx_id = -1 uses CPU, which is very stable on macOS
        app.prepare(ctx_id=-1, det_size=(640, 640))
    except Exception as e:
        sys.stdout = original_stdout
        print(json.dumps({
            "download": False,
            "reason": f"模型載入錯誤: {str(e)}",
            "peopleCount": 0,
            "isGroupPhoto": False,
            "error": str(e)
        }))
        return

    # 1. Load reference images and extract embeddings
    ref_embeddings = []
    if os.path.exists(ref_dir):
        files = os.listdir(ref_dir)
        # Determine if we should only look for ref_ files or any image files.
        # If there are files starting with 'ref_', we only use those. Otherwise, we use all images.
        has_ref_prefix = any(f.startswith('ref_') and f.lower().endswith(('.jpg', '.jpeg', '.png', '.webp')) for f in files)
        
        for f in files:
            is_valid_image = f.lower().endswith(('.jpg', '.jpeg', '.png', '.webp'))
            if is_valid_image:
                if has_ref_prefix and not f.startswith('ref_'):
                    continue
                ref_path = os.path.join(ref_dir, f)
                img = cv2.imread(ref_path)
                if img is not None:
                    try:
                        faces = app.get(img)
                        if len(faces) > 0:
                            # Sort by face bounding box area to get the largest face
                            faces = sorted(faces, key=lambda x: (x.bbox[2]-x.bbox[0])*(x.bbox[3]-x.bbox[1]), reverse=True)
                            ref_embeddings.append(faces[0].normed_embedding)
                    except Exception as e:
                        print(f"Warning: Failed to process reference image {f}: {str(e)}", file=sys.stderr)

    # 2. Analyze target image
    if not os.path.exists(target_path):
        sys.stdout = original_stdout
        print(json.dumps({
            "download": False,
            "reason": f"找不到待比對的照片: {target_path}",
            "peopleCount": 0,
            "isGroupPhoto": False
        }))
        return

    img = cv2.imread(target_path)
    if img is None:
        sys.stdout = original_stdout
        print(json.dumps({
            "download": False,
            "reason": "讀取待比對照片失敗",
            "peopleCount": 0,
            "isGroupPhoto": False
        }))
        return

    try:
        faces = app.get(img)
    except Exception as e:
        sys.stdout = original_stdout
        print(json.dumps({
            "download": False,
            "reason": f"辨識照片失敗: {str(e)}",
            "peopleCount": 0,
            "isGroupPhoto": False,
            "error": str(e)
        }))
        return

    people_count = len(faces)
    is_group_photo = False  # Disabled group photo logic as requested

    is_jim_detected = False
    max_sim = -1.0
    faces_data = []
    THRESHOLD = 0.45

    # Compare detected faces with reference embeddings
    if len(ref_embeddings) > 0 and people_count > 0:
        for face in faces:
            embedding = face.normed_embedding
            face_max_sim = -1.0
            for ref_emb in ref_embeddings:
                # Cosine similarity of two normalized vectors is their dot product
                sim = float(np.dot(embedding, ref_emb))
                if sim > face_max_sim:
                    face_max_sim = sim
            
            is_jim = face_max_sim >= THRESHOLD
            if is_jim:
                is_jim_detected = True
            
            if face_max_sim > max_sim:
                max_sim = face_max_sim

            # bbox values can be float, convert to int for JSON serialization
            bbox = [int(x) for x in face.bbox]
            faces_data.append({
                "bbox": bbox,
                "similarity": float(face_max_sim),
                "isJim": bool(is_jim)
            })

    download = is_jim_detected

    if is_jim_detected:
        reason = f"偵測到 Jim (相似度: {max_sim:.2f})"
    else:
        if len(ref_embeddings) == 0:
            reason = f"未偵測到 Jim (尚未同步 Jim 參考相片，照片中共有 {people_count} 人)"
        else:
            reason = f"未偵測到 Jim (最大相似度: {max_sim:.2f}，照片中共有 {people_count} 人)"

    # Get image dimensions (width, height)
    height, width = img.shape[:2]

    result = {
        "download": download,
        "reason": reason,
        "peopleCount": people_count,
        "isGroupPhoto": is_group_photo,
        "targetSize": [int(width), int(height)],
        "faces": faces_data
    }

    sys.stdout = original_stdout
    print(json.dumps(result))

if __name__ == '__main__':
    main()
