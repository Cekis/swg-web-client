# WebGL renderer and shader translator (browser port)

This folder is the source of the browser port's graphics layer: `libswg_webgl.a` (draw/, program/, source/) and
`libswg_shader.a` (translator/), as built for build E2. `build.sh SRC OUT` builds both.

## What is missing here, and why

Ten files are not published. Most are needed to build the layer, so this folder does not build as it stands.

| File | Included by | What it is |
|---|---|---|
| `translator/Assembly.inc` | `translator/Vertex.cpp` | GLSL translations of the original game's vertex shader programs |
| `translator/Layouts.inc` | `translator/Vertex.cpp` | GLSL translations of the original game's shader programs, per vertex layout |
| `draw/GradeCatalog.inc` | `draw/Grade.inc` | A table of the original game's archive and asset file names with sizes |
| `draw/GradeShader.inc` | `draw/Grade.inc` | GLSL translated from the remaster's compiled color grading programs |
| `draw/Published.frag` | - | A single-file GLSL translation of the same kind as `GradeShader.inc` |
| `source/ProfileBytes.inc` | `source/Profile.cpp` | Bytes of the remaster's compiled color grading programs, used as an exact match check |
| `draw/ContactBytes.inc` | `draw/ContactIdentity.h` | Bytes of the remaster's compiled contact shadow program, used as an exact match check |
| `draw/Reference.frag` | - | A remaster shader program in GLSL |
| `draw/Fullscreen.vert` | - | A remaster full-screen vertex program in GLSL |
| `THIRD-PARTY-NOTICES.md` | - | Licence notices for methods by others used in this layer |

Why each is held:

- `GradeShader.inc` and `Published.frag` contain a hash function (`hash12`) in the form of "Hash without Sine",
  attributed to Dave Hoskins. Its licence could not be confirmed, so they stay held until it is.
- `ProfileBytes.inc` and `ContactBytes.inc` are byte copies of compiled programs. They will be replaced by a length and a
  SHA-256 in a later graphics set.
- `Reference.frag`, `Fullscreen.vert` and `THIRD-PARTY-NOTICES.md` are held until their release review is done.

The first three are derived from the original game's data. That data belongs to the player's own game client, not to this
project, so it is not published here. The plan is to produce the translations at first start from the player's own
installed client instead of shipping them.

The two terrain files that carry undecided QA controls (`ClientDynamicRadialFloraManager.cpp`,
`ClientProceduralTerrainAppearance.cpp`) are also held back until the owner decides on those controls.

Methods by others used in this layer and their licences will be listed in `THIRD-PARTY-NOTICES.md` once it is published.
