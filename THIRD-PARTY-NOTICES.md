# Third-party material

| What | Where | Licence |
|---|---|---|
| Rulings, appeals, procedures and activity reports of the Land Registry and Settlement of Rights Authority | `docs/data/` | Published by the Ministry of Justice on gov.il. Judgments and official publications are outside copyright under section 6 of the Israeli Copyright Act, 2007, where that section applies; the rest is used under gov.il's terms. |
| Text of statutes and regulations | `docs/data/t/l-*.txt` | Open Book of Laws, Hebrew Wikisource, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Split into sections here; the same licence applies to those files. |
| multilingual-e5-small, trimmed to Hebrew and quantised | `docs/models/e5-small-he/` | MIT, intfloat / Microsoft |
| multilingual-e5-large (vectors only) | `rag/` | MIT, intfloat / Microsoft |
| transformers.js 3.8.1 | `docs/vendor/transformers/` | Apache-2.0, Hugging Face. Modified: in `transformers.min.js` the default download address was replaced by the local folder, so the site never loads code from another server |
| ONNX Runtime Web (WebAssembly) | `docs/vendor/transformers/` | MIT, Microsoft |
| MapLibre GL JS 5.24.1 | `docs/vendor/maplibre/` | BSD-3-Clause |
| mapbox-gl-rtl-text | `docs/vendor/maplibre/` | BSD-2-Clause, Mapbox |
| topo-il, "מפה לעם", by Guy Zomer: the parser of block and parcel numbers, the index of blocks and the places of some rulings | `docs/js/parcel.js`, `docs/data/gush-index.json`, `docs/data/map.json` | MIT, see `docs/vendor/maplibre/topo-il-LICENSE.txt` |
| Parcel outlines of the Survey of Israel, through the public service of over.org.il ("גרסאות לעם") | `docs/data/map.json` | Public data of the State of Israel |
| Background map, loaded from tiles.openfreemap.org only when the map tab opens | not included | OpenFreeMap (MIT), OpenMapTiles (CC BY 4.0), data © OpenStreetMap contributors (ODbL) |
| Heebo, Frank Ruhl Libre, IBM Plex Mono | `docs/fonts/` | SIL Open Font License 1.1 |
| Tesseract OCR with the Hebrew model (build time only) | not included | Apache-2.0 |
| PyMuPDF (build time only) | not included | AGPL-3.0 or commercial |

The painted images of the building were made from photographs and renderings of the Ministry of Justice campus.
The front view is based on a rendering by Amir Mann-Ami Shinar Architects and Planners.
The CDO logo and the Ariel Nevo logo are not licensed for reuse.
No licence has been chosen yet for the code of this repository.
