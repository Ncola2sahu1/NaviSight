# NaviSight | Accessible Spatial Ambient Audio Map

NaviSight is a high-fidelity frontend dashboard designed for low-vision and visually impaired individuals. It provides real-time spatial assistance using a strict monochrome, high-contrast visual radar map and synthesized ambient spatial audio.

## Design Philosophy & Accessibility Standards

- **Strict Monochrome Contrast**: Developed in absolute black (`#000000`) and pure white (`#FFFFFF`) with heavy, tactile borders (`3px` - `4px` solid). No grays, shadows, or color gradients are used, ensuring maximum legibility for individuals with extreme low vision.
- **Large & Geometric Typography**: Uses **Space Grotesk** and **Outfit** fonts, set to large sizes and bold weights for clear readability.
- **Tab-Sequenced Navigation**: Interactive layout flows logically via keyboard focus tracking (`Tab` index sequence). Focus rings are thick, high-visibility white outlines. Focus states automatically invert color palettes (white text on black background flips to black text on white background) to provide clear visual focus indication.
- **ARIA & Screen-Reader Support**: Embedded with extensive screen-reader roles, properties, and live regions (`aria-live="polite"` and `aria-live="assertive"`) that audibly announce system actions, clicked coordinates, and navigational status changes.

---

## Interactive Audio & Guidance Engine

1. **Ambient Audio Map (HTML5 Canvas)**
   - Visualizes a circular radar scanner sweeping 360° continuously.
   - Drawn in stark white on a black background, plotting concentric distance rings (10m - 50m) and obstacle locations.
   - **Web Audio API Synthesis**: As the radar line sweeps past obstacle nodes, it synthesizes spatial audio pings. Pings are dynamically panned **left** or **right** in stereo based on relative position, and pitch-scaled (nearer pings have higher frequency/pitch).
   - **Manual Canvas Pings**: Clicking anywhere on the radar canvas places a custom obstacle, triggers an immediate spatial beep, and verbally speaks the location coordinates (e.g. *"Obstacle detected: 14 meters, at 4 o'clock"*).
   - **Tactile Canvas Focus**: Arrow keys (`Up`, `Down`, `Left`, `Right`) allow focus-locked directional pings (12 o'clock, 6 o'clock, etc.) with custom verbal updates.

2. **Spatial Guidance Panel**
   - **Destination Input**: A large text box that triggers speech synthesis routing guidelines.
   - **Interactive Beacons**: Selecting nearby beacons (Cafe, Crosswalk, Metro Station) locks the audio sweep onto the beacon, snaps the sonar line, and speaks distance details.

3. **Tactile Control Deck & Voice Recognition**
   - **Audio Frequency**: Controls pitch ranges for sonar pings (`[ - ]` / `[ + ]` buttons).
   - **Speech Rate**: Dynamically changes TTS utterance rate.
   - **Haptic Sync**: Activates visual screen shaking overlays to represent physical vibrations during sonar scans and collision warnings.
   - **Voice Commands Engine (Web Speech API)**: Press `[V]` or click "Voice Commands: OFF" to activate the microphone listener. Users can direct the app using verbal commands like:
     - *"Go to [landmark/address]"* (Sets destination and starts guidance instructions)
     - *"Pause scanning"* / *"Resume scanning"* (Controls the radar line)
     - *"Pulse radar"* (Emits manual sonar pulse sweep)
     - *"Mute audio"* / *"Unmute audio"* (Toggles ambient sound pings)
     - *"Lock Cafe"* / *"Lock Crosswalk"* / *"Lock Metro Station"* (Snaps sonar line to specific beacon)
     - *"Reset dashboard"* (Clears destination and obstacles)
     - *"What can you do"* (A vocal help query that reads out all possible commands)

---

## Keyboard Shortcuts Reference

Navigate efficiently without a mouse:

| Key | Action | Screen Reader Announcement |
| :--- | :--- | :--- |
| `[Space]` | Pause / Resume Sonar scanning line | *"Sonar scanning sweep paused/resumed"* |
| `[M]` | Mute / Unmute spatial synthesis | *"Audio feedback muted/active"* |
| `[P]` | Trigger manual high-frequency sonar pulse | *"Triggering high frequency sonar sweep pulse"* |
| `[G]` | Focus Destination input field | *"Destination input field focused"* |
| `[V]` | Toggle Voice Command listening microphone | *"Voice command mode activated/deactivated"* |
| `[1]` | Focus & Lock Cafe beacon (12 o'clock) | *"Spatial audio locked on Cafe..."* |
| `[2]` | Focus & Lock Crosswalk beacon (3 o'clock) | *"Spatial audio locked on Crosswalk..."* |
| `[3]` | Focus & Lock Metro Station beacon (9 o'clock)| *"Spatial audio locked on Metro Station..."* |
| `[Esc]` | Clear Destination field & reset dashboard | *"NaviSight dashboard reset..."* |

---

## Running the Application Locally

NaviSight requires **no dependencies** or complex frameworks. Since it leverages native HTML5 Web Audio and Speech APIs, you can run it instantly:

1. Open `index.html` directly in any modern web browser (Google Chrome, Firefox, Microsoft Edge, or Safari).
2. For local server support, run:
   ```bash
   npx static-server
   ```
   or if using VSCode, use the **Live Server** extension.

*Note: Browsers block sound synthesis until the user interacts with the page. Click the **"Simulate Ambient Sound"** button or click on the radar screen to activate the audio spatializer.*
