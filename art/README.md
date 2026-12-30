# Making the miniature sets

The wedding garden, sugar flowers, birthday candles, toys, chair and study are procedural 3D scenes. The two wedding shots use the same soundtrack and replace the cake topper. The studio portraits have different cameras and backgrounds from the films. The duck appears only in the teaching material.

The files use Blender’s `bpy` Python module and Cycles. Development renders used Python 3.13, Blender 5.2.6 and Metal on Apple Silicon. The source MP4 files and the JPEG reference portraits are already included. No Blender install is necessary for the listener.

## Render a preview

In a separate environment with compatible `bpy` installed, start here in `art/`. The scripts share geometry and camera helpers by reading the neighboring source files. Keep them together.

```sh
TEST=1 W=800 N=6 SHOTS=24,78,136 python sugar.py dino
TEST=1 W=800 N=6 SHOTS=100 python chair.py bear
TEST=1 W=480 N=6 SHOTS=54 python visitor.py visitor
W=540 N=8 python reference.py frog
```

The output is under `render/<subject>/`. Set `METAL=1` on a compatible Mac to request GPU rendering. Omit it for CPU. Existing numbered frames are skipped. Use a clean render directory when changing camera settings.

## Frame sequences

These are starting settings for generating the pictures. Full sequences take significant time and disk space. Use 24 frames per second. The films incorporate edited sound, cut points and encoding in addition to the pictures.

```sh
for subject in dino orbit cup
do
  TEST=0 W=1280 N=17 STOP=158 F=.078 python sugar.py "$subject"
done
TEST=0 W=1280 N=17 STOP=240 EV=.05 python chair.py bear
for angle in visitor again
do
  TEST=0 W=600 N=14 STOP=96 EV=-.23 F=.178 python visitor.py "$angle"
done
for subject in dino orbit cup bear frog book
do
  W=640 N=12 python reference.py "$subject"
done
```

The [reference album](../kits/party/objects.json) includes two distractors. Portrait similarity is intended for these small objects and for a view the listener explicitly saves. No people are identified.

## Assets

- The staged family voices and sounds are synthetic. Deepgram Aura-2 voices the agent in the example films. Scripted dialogue, captions and sound labels remain editable in the [film metadata](../kits/party/clips.json). Never represent the voices as participant feedback.
- The interface bundles [DM Sans](../public/fonts/dm-sans-License.txt), [Fraunces](../public/fonts/fraunces-License.txt) and [Lucide icons](../public/icons/LICENSE) with their notices.
- Optional inference uses quantized [CLIP ViT-B/32](https://huggingface.co/Xenova/clip-vit-base-patch32), [Florence-2 base fine-tuned](https://huggingface.co/onnx-community/Florence-2-base-ft) and [multilingual E5 small](https://huggingface.co/Xenova/multilingual-e5-small) from their pinned sources. Weights are downloaded separately. See the [manifest](../scripts/models.json).
