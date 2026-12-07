# Portfolio 3D renders

The PCB scenes use the project’s native KiCad geometry. Blender adds studio materials, simplified component bodies aligned to the footprint data, and lighting. The exploded view offsets the main layer and component groups for readability. The warehouse scene places shelves, its closure, and both routes using the coordinates from the simulation benchmark.

Regenerate from the repository root with KiCad and its system Python bindings, Node.js, Blender 4.3, and Pillow. Render files go into a temporary directory.

```sh
render_work=$(mktemp -d)
/usr/bin/python3 design-assets/export_boards.py "$render_work"
node robotics/export.ts > "$render_work/warehouse.json"
for view in assembly exploded rs485 warehouse adc-input-filter adc-input-filter-exploded i2c-level-shifter i2c-level-shifter-exploded; do
  blender -b --python-exit-code 1 --python design-assets/render.py -- "$render_work" "$view" || exit 1
done
python design-assets/pack.py "$render_work"
```
