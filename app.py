from pathlib import Path
from zipfile import ZipFile, BadZipFile

from flask import Flask, Response, jsonify, render_template

app = Flask(__name__)

MODEL_ARCHIVE = (
    Path(app.root_path)
    / "static"
    / "models"
    / "sunflower"
    / "sunflower-optimized.zip"
)
MODEL_MEMBER = "sunflower.glb"


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/health")
def health():
    return jsonify({"status": "online", "service": "Sunflower 3D"})


@app.route("/model/sunflower.glb")
def sunflower_model():
    if not MODEL_ARCHIVE.is_file():
        return jsonify({"error": "Optimized sunflower model archive is missing"}), 404

    try:
        with ZipFile(MODEL_ARCHIVE, "r") as archive:
            info = archive.getinfo(MODEL_MEMBER)
            model_size = info.file_size
    except (BadZipFile, KeyError, OSError) as exc:
        app.logger.exception("Could not inspect sunflower model archive")
        return jsonify({"error": "Sunflower model archive is invalid", "details": str(exc)}), 500

    def stream_model():
        try:
            with ZipFile(MODEL_ARCHIVE, "r") as archive:
                with archive.open(MODEL_MEMBER, "r") as model_file:
                    while True:
                        chunk = model_file.read(1024 * 1024)
                        if not chunk:
                            break
                        yield chunk
        except Exception:
            app.logger.exception("Error streaming sunflower model")
            raise

    return Response(
        stream_model(),
        mimetype="model/gltf-binary",
        headers={
            "Content-Length": str(model_size),
            "Cache-Control": "public, max-age=86400",
            "Content-Disposition": 'inline; filename="sunflower.glb"',
            "X-Content-Type-Options": "nosniff",
        },
    )


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=False)
