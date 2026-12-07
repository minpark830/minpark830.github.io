"""Export native KiCad meshes and footprint positions for the portfolio renders."""
import json
from pathlib import Path
import subprocess
import sys

import pcbnew

ROOT = Path(__file__).resolve().parents[1]
WORK = Path(sys.argv[1])
WORK.mkdir(parents=True, exist_ok=True)

def xy(position):
    return [pcbnew.ToMM(position.x), pcbnew.ToMM(position.y)]

boards = sys.argv[2:] or ("current-monitor", "rs485-interface", "adc-input-filter", "i2c-level-shifter")
for board_name in boards:
    board_file = ROOT / "circuit-projects" / board_name / (board_name + ".kicad_pcb")
    subprocess.run(["kicad-cli", "pcb", "export", "glb", "--force", "--board-only", "--include-pads",
                    "--include-tracks", "--include-silkscreen", "--include-soldermask",
                    "-o", str(WORK / (board_name + ".glb")), str(board_file)], check=True)
    board = pcbnew.LoadBoard(str(board_file))
    shape = []
    for footprint in board.GetFootprints():
        shape.append({
            "position": xy(footprint.GetPosition()),
            "angle": footprint.GetOrientationDegrees(),
            "reference": footprint.GetReference(),
            "package": str(footprint.GetFPID().GetLibItemName()),
            "pads": [xy(pad.GetPosition()) for pad in footprint.Pads()],
        })
    bounds = board.GetBoardEdgesBoundingBox()
    data = {"parts": shape, "center": xy(bounds.Centre()), "thickness": pcbnew.ToMM(board.GetDesignSettings().GetBoardThickness())}
    (WORK / (board_name + ".json")).write_text(json.dumps(data))
