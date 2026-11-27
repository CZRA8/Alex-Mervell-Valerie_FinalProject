# MicroBioMusic

**By Alex, Mervell & Valerie**

---

## 1. Creative Motivation & Intended Use

Our project was conceptualised from a personal experience of one of our members with the microbiome and its influence on overall health and well-being. After dealing with a medical condition directly tied to the state of the gut, we became interested in the microscopic ecosystem and its power to affect us based on how we cultivate or influence it. Our group therefore set out to create a virtual microbiome containing organisms that respond to music and hand gestures and influence one another through their interactions.

For our target audience, it would be for anybody visiting a physical exhibition, anyone online, musicians who want to connect their DAWs to the visual and even parents or teachers who want a fun way to introduce the concept of the gut microbiome to their children. We hoped to create an experience for an audience that could bring them closer to a biological realm that they would otherwise never get to directly interact with.

Our initial inspiration also revolved around the concept of a “microbiome rave” where we imagined an entire ecosystem of gut bacteria dancing to music, with vibrant garish colours, unpredictable movements and a pulsing glow. We felt that there was something absurd and kind of delightful about bringing an otherwise clinical and microscopic subject into a psychedelic environment. We hence hoped the mechanism of the piece would be a sort of visual synaesthesia to music, where sound could be translated into movement, colour and the behaviour of an entire ecosystem. Ideally, the experience would spark curiosity and encourage people to engage with the subject through playing and experimenting.

---

## 2. Implementation, Generative Techniques & Tools

### Generative Techniques & Code Architecture
We structured the sketch into modular stages (constants/state, setup, main update/render loop, hand gesture tracking, audio/rate-limiting/keyboard input, generative classes, visual/color utilities, and control panel) so audio, simulation, and rendering stay responsive:

* **Week 4 — Waves and Distribution:** Polar interference waves (`drawField()`) combine radial distance/tunnel phase and angular harmonics with Perlin noise distortion (`noise(...)`) and HSV color interpolation (`hsvToRgb(...)`) between shifting hues (`hueA`, `hueB`). Playing notes updates wave frequencies (`tf1`, `tf2`), `fieldLevel`, and `zoomKick`, while `Bacterium`, `Strip`, and `Particle` spawn and distribute across the canvas using noise flow fields and pitch-class mapping.
* **Week 6 — Autonomous Agents & Conway’s Game of Life:** `Bacterium` agents move with steering, wind noise, boundary wrapping, energy/lifespan decay, division (`babies`), and shockwave pulses on death (`pulses`). A wrapped 2D cellular grid (`stepGrid()`, `seedLife()`, `drawLife()`) runs Conway’s Game of Life rules; bacteria gain energy from living cells and occasionally consume them, while note bursts and particle hatching seed new life cells.
* **Week 7 — Cybernetics, Emergence & Steersman:** Feedback loops link user input, brightness sensing (`brightAt()` from the downscaled `sense` buffer), flocking (`flock()`), and hand gestures (`onHands()`, `getHandForce()`) to steer organisms and regulate system density. Bacteria steer toward brighter trails (`P.gain`), separate/align/cohere (`P.flock`), and respond to debounced `'fist'` (attraction) and `'open'` (repulsion) hand gestures—creating emergent clusters, collisions, and ripples without hard-coded choreography.
* **Week 9 — Fractals and Recursion:** Recursive branching and nested geometry drive organic structures across the ecosystem: `branch()` draws recursively splitting tendrils from `Strip` heads, `villus()` grows swaying border branches along the top and bottom walls (`drawWalls()`), and `drawRings()` renders multi-level nested, orbiting elliptical rings inside bacteria and around active note strips.

### Technical Challenge Overcome (Keyboard & Hand Gesture)
One of the challenges faced when implementing the keyboard input was preventing a burst of keyboard input, triggering many sounds and visual effects in a time, making the canvas crowded and adding onto the processing load. We chose to resolve the problem by creating a 2-second window that allows up to 6 musical key presses, then rejects further note presses. This gives users room to play a phrase, while preventing sustained rapid input from creating new effects. For hand gestures, we ran `ml5.handPose` at a throttled rate (`HAND_FPS = 15`) on a `320x240` video stream and debounced `'fist'` and `'open'` classifications over `STABLE_FRAMES` (`3` consecutive detections) to prevent flickering forces and unintended pulse spam.

### Software Tools & Libraries
* **p5.js** (`createCanvas`, offscreen `createGraphics` buffers for trails/sensing/interference/bloom, vector math, Perlin noise, and DOM controls)
* **p5.sound** (`p5.Oscillator` voice pool with triangle fundamental + sine octave overtone, `midiToFreq`, `userStartAudio`)
* **ml5.js (`handPose`)** for real-time webcam hand landmark tracking and gesture interaction

---

## 3. Evaluation, Challenges & Future Directions

We think the sense of energy and liveliness, as well as the delight we hoped to evoke, was accomplished. The relationship between the musical input mechanism and the resulting visuals was fun in its tone and did have the synesthesia mechanism we had hoped for. Audience reactions to the piece were laughter and active engagement with both interactive aspects. The use of code created sort of this idea of unpredictability in the elements, which was the main mechanism that caused the excitement and interest, which we felt aligned with the strengths of the medium.

One thing we found challenging was finding a way to enter values that made the visual relatively palatable to look at even after a lot of musical inputs were entered. We wanted the bacteria to respond to the light, leaving a trail behind, but we realised that the resulting visuals were very bright and became overwhelming and chaotic. Hence, we had to ensure we didn't have values too high for elements like gain, bloom and wind and had them high enough for fade and have each bacterium gradually lose energy and lifespan and die when either reaches zero and is removed. We also added a population cap to ensure less visual clutter.

The visual language and interaction mechanics of the project were also something we questioned after critique. Feedback we received included the idea of the interaction mechanisms evoking a sort of strange, grotesque feeling, like you are grabbing at the stomach. While this was not necessarily a negative quality, it made us realise that the framing and context of an interactive installation could significantly alter how audiences interpret the same visual material. This effect was especially present when the screen would be positioned at a person's stomach, making the interaction in this manner feel more intrusive.

Given more time, we would be interested in developing the project into a more immersive installation, perhaps presenting the microbiome as an enlarged, sculptural internal environment to be projected. Rather than simply inviting audiences to interact with bacteria through gestures, we could explore positioning them as medical practitioners examining and intervening in an unfamiliar biological ecosystem, which would justify the invasive interactive mechanisms more. The visuals could also shift to be more grotesque in texture while still maintaining the vibrancy to create a more uncanny feeling. We would have hoped to push the project beyond a music-reactive visualisation into a more convincing simulation of an interconnected living system, perhaps with the effect of dissonant and harmonious-sounding notes and how they would affect it differently. I think something we would also explore would be including more emergent properties from the pacing and combination of notes played on the bacteria's behaviour. We think these elements would help align its concept and make the experience of interacting with it more impactful and resonant.

---

## 4. Credits & Authorship

### Our Work (Alex, Mervell & Valerie)
* Project concept, visual microbiome aesthetic, and interactive design
* Custom p5.js simulation architecture (`Bacterium`, `Strip`, `Particle`, `drawField`, `drawWalls`, `stepGrid`, `seedLife`, `drawLife`, `drawNoteArt`, `drawHandOverlay`)
* Keyboard note mapping, 6-press / 2-second rate limiter, hand gesture state/force logic, and control panel UI

### Third-Party Libraries & References
1. ml5.js HandPose Reference: https://docs.ml5js.org/#/reference/handpose
2. Processing Foundation. *p5.sound Library Reference*. https://p5js.org/reference/p5.sound/
3. Roads, C. (1996). *The Computer Music Tutorial*. MIT Press. (Referenced for two-oscillator additive harmonic layering: triangle fundamental + octave sine overtone).
4. Collopy, F. (2000). "Color, Form, and Motion: Dimensions of a Musical Art of Light." (Referenced for mapping chromatic pitch classes to a 360° hue wheel).
5. Loy, G. (1985). "Musicians Make a Standard: The MIDI Phenomenon." *Computer Music Journal*, 9(4), 8–26. MIT Press. (Referenced for polyphonic voice assignment limits in digital synthesizers and why stealing the earliest-triggered active voice minimizes audible artifacts when voice limits are reached.)

---

## 5. Compiling & Running Instructions

1. **Project Files:** Place your `index.html` and sketch `.js` file in the same folder, ensuring `p5.js`, `p5.sound.min.js`, and `ml5.js` are included in `index.html` (no separate compilation step is required).
2. **Run via a Local Server:** Because `ml5.handPose` and webcam access (`createCapture(VIDEO)`) require a local server or HTTPS context rather than `file://`, serve the folder using a local server (for example, `npx serve` or VS Code Live Server) or open it in the p5.js Web Editor.
3. **Grant Permissions & Interact:**
   * Allow **camera** access when prompted for hand-gesture tracking (or toggle **Webcam Background** in the control panel).
   * Press a musical key (`a`, `w`, `s`, `e`, `d`, `f`, `t`, `g`, `y`, `h`, `u`, `j`, `k`, `o`, `l`, `p`, `;`) to unlock Web Audio and play notes.
   * Use **`z` / `x`** to shift octaves, **`Space`** to clear and re-seed the canvas, and the buttons below the canvas to toggle **Auto Play**, **Webcam Background**, and **Sound**.