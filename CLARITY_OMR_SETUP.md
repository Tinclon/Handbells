# Clarity-OMR Setup for Handbells Transcription

## Status
Clarity-OMR (Optical Music Recognition tool) is mostly set up but hits an SSL certificate verification issue on macOS when downloading pre-trained models from HuggingFace.

## What's Installed
- Clarity-OMR repo cloned at: `/private/tmp/claude-502/.../scratchpad/Clarity-OMR/`
- Python venv at: `/private/tmp/claude-502/.../scratchpad/clarity_env/`
- All dependencies installed:
  - PyTorch (CPU), transformers, ultralytics, music21, lxml, pymupdf, etc.
  - huggingface_hub (but SSL verification fails when downloading models)

## Issue
macOS Python's SSL context doesn't trust HuggingFace's certificate chain. Workarounds tried:
- Environment variables (PYTHONHTTPSVERIFY, HF_HUB_DISABLE_TELEMETRY) — didn't work
- Python ssl context patching — huggingface_hub bypasses it internally
- Patching Clarity-OMR's model_assets.py — SSL verification still fails

## Solution for Future Use
1. **Docker approach** (recommended): Run Clarity-OMR inside a Docker container where SSL is preconfigured
2. **Manual model download**: Download yolo.pt and model.safetensors manually from HuggingFace web UI, place in `Clarity-OMR/info/`, then run OMR
3. **Linux/Windows**: SSL issues are macOS-specific; Clarity-OMR works fine on Linux

## How to Use Once Fixed
```bash
cd /path/to/scratchpad/Clarity-OMR
source ../clarity_env/bin/activate
python omr.py /path/to/sheet_music.pdf -o output.musicxml
```

Output MusicXML can then be parsed to extract:
- Precise note pitches (no manual calibration needed)
- Exact durations (tied notes, dotted notes, rests all parsed)
- Lyrics and staff assignments (melody vs. accompaniment)

This would dramatically speed up future song transcriptions vs. manual PDF reading.
