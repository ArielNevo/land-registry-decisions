#!/bin/bash
# Rebuild everything downstream of the downloaded files. The two model steps wait in the Mac's heavy-work queue.
set -e
cd "$(dirname "$0")/.."
PY=.venv/bin/python
GUARD="python3 $HOME/AI-Studio/scripts/heavy_guard.py"
# scanned rulings: raw/ocr is kept between runs; 01c draws the pages and 01d reads them when a new scan appears
$PY scripts/02_extract.py
$PY scripts/02c_rules_laws.py
$PY scripts/02d_reports.py
$PY scripts/02e_corpus.py
$GUARD --label "land registry: e5-large" -- "$HOME/AI-Studio/.venv/bin/python" scripts/03_build_rag.py
$PY scripts/04_build_graph.py --keep-topics   # without the flag the topics are formed anew: read them and update rag/topic_names.json
$PY scripts/05a_official_stats.py
$PY scripts/05_build_site_data.py
$PY scripts/05b_build_index.py
$GUARD --label "land registry: web model" -- $PY scripts/06_build_web_model.py
$PY scripts/02f_procedure_units.py
$PY scripts/05c_procedures.py      # stops if a quote in data/proc/analysis no longer stands in the source
$PY scripts/05d_rules.py           # the same check for the single rules
$GUARD --label "land registry: procedure vectors" -- $PY scripts/06b_proc_vectors.py
$PY scripts/05f_appeal_lines.py   # stops if a chosen sentence no longer stands in its decision
$PY scripts/05g_paths.py          # stops if a quotation in data/paths.json no longer stands in its ruling
$PY scripts/05e_map.py --fetch     # official blocks and parcels (GovMap), fetched once into raw/govmap/
python3 scripts/hash_files.py      # content ids of the large files, so browsers keep the ones that did not change
node tests/engine.test.mjs
node tests/paths.test.mjs
node tests/counter.test.mjs
node tests/heavy.test.mjs
node tests/caserules.test.mjs
node tests/answers.test.mjs   # every wording fits the answer it opens
if [ -f .cache/proc_near.vec ]; then node tests/proc_near.mjs; fi
# search quality on fixed questions: tests/embed.py writes their vectors to .cache/exam_vectors.json (see the head of the file)
if [ -f .cache/exam_vectors.json ]; then node tests/search_exam.mjs .cache/exam_vectors.json; node tests/proc_exam.mjs .cache/exam_vectors.json; fi
$PY tests/check_site.py
