# Architecture

## BB84 protocol flow

```mermaid
flowchart LR
    A[Alice prepares bit and basis] --> C[Quantum channel]
    E[Eve intercept-resend, optional] -. intercepts .-> C
    C --> N[Channel noise]
    N --> B[Bob measures in random basis]
    B --> P[Public basis comparison]
    P --> S[Sifting: keep matching bases]
    S --> Q[Estimate QBER]
    Q --> D{QBER above 11%?}
    D -- Yes --> X[Abort and discard key]
    D -- No --> EC[Error correction]
    EC --> PA[Privacy amplification]
    PA --> K[Shared secret key]
    K --> U[Key use: one-time-pad command]
```

The public channel carries basis announcements and post-processing discussion, not raw key bits. The public channel is assumed authenticated. Noise and Eve are modelled as separate controls.

## Factory network

```mermaid
flowchart LR
    CR[Control Room] -->|QKD link k1| BS[Body Shop trusted relay]
    BS -->|QKD link k2| FA[Final Assembly]
    CR -->|QKD link k3| PS[Paint Shop trusted relay]
    PS -->|QKD link k4| FA
    BS -. forwards with XOR .-> F1[k1 XOR k2]
    PS -. forwards with XOR .-> F2[k3 XOR k4]
    Eve((Eve taps fibre)) -. raises QBER .-> BS
```

Each fibre runs its own simulated BB84 session. A relay forwards key material using an XOR value derived from its incoming and outgoing link keys. The receiver recovers the end-to-end key using its own link key. Relays are trusted and can learn the key they forward. If the Body Shop link aborts, the route can use Paint Shop; if both routes abort, the command is held.

## Application structure

```text
quantaqrious-qkd/
├── index.html                 # Single-page app and tab layout
├── css/
│   └── style.css              # Layout, palette and responsive styles
├── js/
│   ├── qkd.js                 # Protocol maths and seeded simulation functions
│   ├── app.js                 # UI rendering and control handlers
│   ├── chart.js               # Canvas chart helper
│   ├── flow.js                # BB84 photon-flow animation
│   ├── validate.js            # Theory/reference validation table
│   └── anim.js                # Animation hook/placeholder
├── sim/
│   ├── qkd_sim.py             # NumPy repeated-run study and CSV output
│   └── qiskit_check.py        # Qiskit Aer BB84 cross-check
├── tests/
│   └── test.js                # Node maths tests
├── results/                   # Simulator CSVs, figures and result notes
├── notebook/
│   ├── qkd_sim.py             # Notebook-side NumPy study
│   ├── results/               # Notebook raw and summary CSVs
│   ├── plots/                 # Notebook figures
│   └── README.md              # Notebook reproduction guide
├── docs/
│   ├── report.md              # Technical report
│   ├── modules.md             # Learning module descriptions
│   ├── guide.md               # User and facilitator guide
│   ├── user-guide.md          # Detailed tab-by-tab guide
│   ├── flow-diagram.svg       # Protocol and factory diagram
│   └── architecture.md        # This file
├── CLAUDE.md                 # Project model and contributor instructions
├── COORDINATION.md           # Shared work board and push log
├── STATUS.md                 # Live team status
└── README.md                 # Project overview and run instructions
```

## Runtime flow

- `index.html` loads `js/qkd.js` before the UI scripts. Protocol calculations are centralised in `QKD`.
- `js/app.js` reads controls, calls the protocol functions and renders tables, charts and factory state.
- `js/flow.js` animates a small sample of the BB84 photon path. `js/validate.js` runs fixed-seed reference checks.
- `sim/qkd_sim.py` writes reproducible NumPy study results. `sim/qiskit_check.py` independently checks BB84 using Aer circuits.
- `tests/test.js` exercises the core maths without a browser.
