# Hand Powers

**Live Demo:** [Hand Powers](https://hand-powers.vercel.app/)

An interactive browser experiment that uses hand gestures and a webcam to control real-time visual effects, Doctor Strange Eldritch rings, and Spider-Man webs.

Built with MediaPipe Hand Landmarker, Three.js, WebGL shaders, and Vite, it combines the live camera feed with a glowing, posterized frame that responds naturally to movement.

Owned and maintained by **Kunal Chauhan** — [Live App](https://hand-powers.vercel.app/) · [Portfolio](https://kunalchauhan-dev.vercel.app/) · [GitHub Repository](https://github.com/burgerbeast7/HAND-POWERS).

## Features

- Real-time hand tracking with MediaPipe
- Two-hand frame and pinch interactions
- Pointing-ripple, open-palm, and Spider-Man "thwip" web-shooter gestures
- Autonomous motion when no hands are visible
- Mouse fallback when camera access is unavailable
- Twelve switchable visual styles: cyberpunk glitch, vaporwave pastel, thermal infrared, liquid chrome, monochrome, comic-book ink, pixel art, RGB split, night vision, sepia film, Doctor Strange Eldritch rings, and Spider-Man webs
- Posterized contours, drips, and color distortion
- GPU-rendered fullscreen effects with Three.js
- GPU tracking when supported, with a CPU fallback
- Responsive layout for desktop and mobile browsers

## Controls

| Gesture | Effect |
| --- | --- |
| Thumbs and index fingers separated | Place both hands to form the four frame corners |
| Pinch | Pull one corner forward and enter the focus state |
| Point | Move a glowing ripple with the index fingertip |
| Open palm | Expand the frame and increase visual drips |
| Closed or relaxed hands | Contract the frame |
| No hands detected | Transition into autonomous idle motion |
| Make a fist | Turn the filter off |
| Quickly tap thumb and middle finger together, then release | Cycle to the next visual style (snap-like gesture) |
| Index + pinky extended, middle + ring curled ("thwip") | Shoot Spider-Man web strands in Spider-Man webs mode |

With mouse fallback enabled, move the cursor to steer the frame, use the mouse wheel to resize it, and click/hold to shoot webs in Spider-Man webs mode.

Use the **Style** menu in the top-right corner to switch between the twelve visual styles or turn the filter off. Snaps cycle through all twelve styles, and a fist turns the filter off. These gestures require camera-based hand tracking.

## Tech Stack

- JavaScript
- Three.js
- MediaPipe Tasks Vision
- WebGL and GLSL
- Vite
- WebRTC

## Project Structure

```text
HAND-POWERS/
├── index.html
├── package.json
├── vite.config.js
├── public/
│   ├── models/
│   │   └── hand_landmarker.task
│   └── wasm/
├── scripts/
│   └── prepare.mjs
└── src/
    ├── main.js
    ├── rig.js
    ├── shader.js
    └── tracker.js
```

## Getting Started

### Prerequisites

- Node.js 18 or newer
- npm
- A modern browser with WebGL and camera support

### Installation

Clone this repository, enter the project directory, and install the dependencies:

```bash
git clone https://github.com/burgerbeast7/HAND-POWERS.git
cd HAND-POWERS
npm install
```

If the project is inside a parent folder, the final directory may instead be:

```powershell
cd .\HAND-POWERS
npm install
```

Start the development server:

```bash
npm run dev
```

Open the URL shown by Vite, usually `http://localhost:5173`, and allow camera access when prompted.

Camera access normally works on `localhost` or HTTPS. Browsers do not allow direct camera access for `file://` pages.

## Production

Create a production build:

```bash
npm run build
```

Preview the build locally:

```bash
npm run preview
```

## Deploy on Vercel

This repository includes `vercel.json` preconfigured for Vite, MediaPipe WASM/model headers, and camera permissions:

- **Framework Preset:** `Vite`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Node.js Version:** `18+`

Import `https://github.com/burgerbeast7/HAND-POWERS` into Vercel and deploy directly.

## MediaPipe Assets

The preparation script copies the MediaPipe WASM runtime and downloads `hand_landmarker.task` when needed.

To keep the app usable without a model download at runtime, keep the model at:

```text
public/models/hand_landmarker.task
```

The application can also try hosted MediaPipe resources as a fallback. Remote fallbacks require an internet connection.

## Browser Permissions

If the camera is blocked or unavailable:

- Check the browser camera permission.
- Close other applications that may be using the camera.
- Use `localhost` or a secure HTTPS URL.
- Use the mouse fallback to preview the visual.

If PowerShell blocks `npm.ps1`, use `npm.cmd` instead:

```powershell
npm.cmd install
npm.cmd run dev
```

## Code Guide

- `src/main.js` — Initializes the renderer and animation loop.
- `src/tracker.js` — Opens the webcam and runs MediaPipe hand tracking.
- `src/rig.js` — Detects gestures and smooths hand movement.
- `src/shader.js` — Contains the visual shader and GPU uniforms.
- `scripts/prepare.mjs` — Prepares local MediaPipe assets.

## Author & Acknowledgements

Copyright (c) 2026 **Kunal Chauhan** — [Portfolio](https://kunalchauhan-dev.vercel.app/).

This project uses open technologies and assets provided by:

- [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker)
- [Three.js](https://threejs.org/)
- [Vite](https://vite.dev/)

## License

This project is licensed under the MIT License — `Copyright (c) 2026 Kunal Chauhan`.

See [LICENSE](./LICENSE) for details.
