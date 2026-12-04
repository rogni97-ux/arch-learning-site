# System map

The macro structure of the learning site: categories, pages and how they link.
Status: ✅ written draft · 🟡 stub · ⬜ not started.

```mermaid
flowchart LR
  HOME[3D model<br/>home view]

  HOME --> CIRC[Circulation]
  HOME --> STR[Structure]
  HOME --> ENV[Envelope]

  CIRC --> STAIRS[Stairs ✅]
  CIRC --> FLOORS[Floor slabs 🟡]
  CIRC --> BALC[Balconies 🟡]

  STR --> LBW[Load-bearing walls ✅]

  ENV --> WIN[Windows ✅]
  ENV --> STONE[Stone cladding ✅]

  STAIRS -.see also.-> FLOORS
  STAIRS -.-> LBW
  LBW -.-> FLOORS
  LBW -.-> STONE
  WIN -.-> STONE
  WIN -.-> LBW
  BALC -.-> FLOORS
  BALC -.-> WIN
  FLOORS -.-> STAIRS
```

Every page is also reachable from the search box (titles, tags, text).

Solid arrows = category → page. Dotted arrows = "See also" links inside articles.

## Pages

| Category | Page | Model layer (key) | Article file | Standards tags | Status |
|---|---|---|---|---|---|
| Circulation | Stairs | `Circulation/Stairs` | `stairs.md` | Israeli Planning & Building Regulations, SI 5281, Fire safety | ✅ draft |
| Circulation | Floor slabs | `Circulation/Floors` | `floor-slabs.md` | SI 466 | 🟡 stub |
| Circulation | Balconies | `Circulation/Balcony` | `balconies.md` | Planning & Building Regulations | 🟡 stub |
| Structure | Load-bearing walls | `Construction/Walls` | `load-bearing-walls.md` | SI 413, SI 466, Home Front Command | ✅ draft |
| Envelope | Windows | `Envelope/Windows` | `windows.md` | SI 5281, SI 1045, LEED | ✅ draft |
| Envelope | Stone cladding | `Envelope/Walls` | `stone-cladding.md` | SI 2378, SI 5281 | ✅ draft |

Each category also has an overview page (`circulation.md`, `structure.md`, `envelope.md`)
reached by clicking the category title in the sidebar.

## Standards tags in use

| Tag | What it is |
|---|---|
| SI 5281 | Israeli green building standard |
| SI 1045 | Thermal insulation of buildings |
| SI 413 | Earthquake resistance of structures |
| SI 466 | Concrete code |
| SI 2378 | Stone cladding of walls |
| LEED | US Green Building Council rating system |
| Home Front Command | Protected space (Mamad) requirements |

## Open questions

- Should "Floors" stay under Circulation or move to Structure? (It is under Circulation in the model.)
- The `Stairs` layer in the model also contains slab-like geometry; check the layer assignment.
- Exact numbers for stair dimensions and stone anchoring thresholds must be verified against current regulations.
- Licensing of article text and images (all diagrams so far were drawn for this site).
