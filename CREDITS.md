# Credits

**Larproom** by Willy.G5. Free software under the GNU General Public License v2 (see LICENSE).

- **M-Film** (https://github.com/HNGSeries/mfilm-canon-film-simulation), GPL-2.0: the 68 film stocks,
  their colour tables (`app/films/luts`, built with M-Film's own tools), and the darkroom maths in
  `app/engine/film.js` and the GPU shaders in `app/gl/` (Cineon log encoding, the scanner's exposure,
  halation, grain), ported from `ml-dev/filmos/fos_dev.c`.
- **spektrafilm** by Andrea Volpato (https://github.com/andreavolpato/spektrafilm), CC BY-SA 4.0:
  the colour of the stocks marked `spektrafilm` in `app/films/stocks.json`.
- **Film emulation LUTs** by Pat David (https://github.com/patdavid/Film-Luts), CC BY-SA 4.0:
  the colour of the stocks marked `lut`.
- **LibRaw** (https://www.libraw.org), LGPL-2.1 / CDDL-1.0, through **libraw-wasm** by ybouane
  (https://github.com/ybouane/LibRaw-Wasm), ISC: reading RAW files.

The colour tables are adaptations of the CC BY-SA works above and are shared under the same licence.
Film names are trademarks of their makers, used only to say which film a look is modelled on.
Larproom is not connected with Kodak, Fujifilm, Ilford, CineStill or any film maker.

