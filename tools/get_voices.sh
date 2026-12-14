#!/bin/sh
# Free local voice files (not in Git). Kokoro-82M v1.0 and the misaki lexicon, both Apache-2.0, pinned to exact revisions. g2p_en.npz is
# checkpoint20.npz from the ttstokenizer 1.1.0 wheel (Apache-2.0). Verify with: sha256sum -c tools/voices.sha256
set -e; cd "$(dirname "$0")/.."; D=models/kokoro; mkdir -p $D/voices
K=https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231
M=https://raw.githubusercontent.com/hexgrad/misaki/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data
curl -sSLf -o $D/model_quantized.onnx $K/onnx/model_quantized.onnx; curl -sSLf -o $D/tokenizer.json $K/tokenizer.json
for v in af_heart af_bella af_sarah bf_emma bf_isabella am_michael am_fenrir am_puck bm_george bm_fable; do curl -sSLf -o $D/voices/$v.bin $K/voices/$v.bin; done
for f in us_gold us_silver gb_gold gb_silver; do curl -sSLf -o $D/$f.json $M/$f.json; done
.venv/Scripts/python -m pip download -q --no-deps -d $D/tmp ttstokenizer==1.1.0
.venv/Scripts/python -c "import zipfile,glob; open('$D/g2p_en.npz','wb').write(zipfile.ZipFile(glob.glob('$D/tmp/*.whl')[0]).read('ttstokenizer/checkpoint20.npz'))"
rm -r $D/tmp; sha256sum -c tools/voices.sha256
