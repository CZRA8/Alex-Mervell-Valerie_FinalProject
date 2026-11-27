// MicroBioMusic by Alex, Mervell & Valerie

// ============================================================
// 1. CONSTANTS, PARAMETERS & STATE
// ============================================================
// Main canvas width and height in pixels
const W = 960, H = 600;
// Conway's Game of Life grid cell size and alpha multiplier for trail layers
const CELL = 20, INK = 0.22;

// Population and rendering limits for smooth performance
const MAX_BACTERIA = 90, SOFT_CAP = 55;
// Maximum counts for particles, note strips, and strip segments
const MAX_PARTICLES = 100, MAX_STRIPS = 10, MAX_LEN = 120;
// Downscale factor for brightness lookup and hand detection rate (FPS)
const SENSE_SCALE = 8, HAND_FPS = 15;

// Key-press anti-spam limits
const MAX_KEY_PRESSES_PER_WINDOW = 6, KEY_WINDOW_MS = 2000;

// Interactive simulation and toggle parameters
const P = {
  gain: 1.2,       // Strength of steering toward brighter trail areas
  wind: 0.6,       // Strength of noise-based flow field
  flock: 0.8,      // Strength of flocking behavior among bacteria
  fade: 24,        // Trail fade speed per frame
  bloom: 0.75,     // Glow layer intensity
  field: 0.6,      // Background interference wave intensity
  auto: false,     // Automatic note generation toggle
  cambg: true,     // Mirrored webcam background and hand skeleton toggle
  sound: true      // Master sound toggle
};

// Offscreen graphics buffers for trails, sensing, interference field and bloom
let trails, sense, field, bloomG;
// Arrays storing active visual entities and floating note glyphs
let bacteria = [], strips = [], pulses = [], particles = [], noteGlyphs = [];
// Conway's Game of Life grid dimensions and 2D array
let cols, rows, grid;

// Visual wave and animation state variables
// Current and previous wave hues for smooth color transitions
let hueA = 200, hueB = 300;
// Interference field frequency parameters and target values for smooth interpolation
let f1 = 0.05, f2 = 4, tf1 = 0.05, tf2 = 4;
// Center coordinates for tunnel effect and target coordinates for smooth camera movement
let ctrX = W / 2, ctrY = H / 2, tcx = W / 2, tcy = H / 2;
// Tunnel phase, zoom kick for pulse effect, and interference field intensity
let tunnelPhase = 0, zoomKick = 0, fieldLevel = 0.3;
// Time counter and auto-play timer for scheduling note events
let t = 0, autoTimer = 0;

// Keyboard-to-semitone mapping and note labels
const KEY_MAP = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, ';': 16 };
const NOTE_NAMES = ['do', 'do♯', 're', 're♯', 'mi', 'fa', 'fa♯', 'so', 'so♯', 'la', 'la♯', 'ti'];
// Current keyboard octave and note velocity
let kbOct = 4, kbVel = 0.8;
// Active held keys, note strips, scheduled auto-releases, and last played pitch class
let keyNotes = {}, held = {}, autoOffs = [], shownPc = 0;
// Timestamps of recent musical key presses for anti-spam limiting
let keyPressTimes = [];

// Audio initialization flag, voice count, and p5.sound oscillator pool
let audioStarted = false;
const NUM_VOICES = 8;
let voices = [];

// Webcam capture, ml5.js HandPose model, and detected hands list
let video, handPose, hands = [];
// Readiness and detection state flags for camera and HandPose
let camReady = false, handReady = false, detecting = false, lastDet = 0, lastHandSeen = 0;
// Smoothed wrist position, target, previous position, and hand velocity vector
let hp = null, hpTarget = null, prevHp = null, hv;
// Current confirmed gesture, candidate gesture, and stability frame counter
let gest = 'none', cand = 'none', candN = 0;
// Gesture interaction radii and required consecutive matching detections
const FIST_R = 320, REP_R = 240, STABLE_FRAMES = 3;
// Reusable hand force object to avoid per-frame allocations
const HF = { fx: 0, fy: 0, p: 0 };
// Hand skeleton landmark connection pairs
const CONNECTIONS = [ [0,1],[1,2],[2,3],
                      [3,4],[0,5],[5,6],
                      [6,7],[7,8],[5,9],
                      [9,10],[10,11],[11,12],
                      [9,13],[13,14],[14,15],
                      [15,16],[13,17],[17,18],
                      [18,19],[19,20],[0,17] ];
// Map of UI toggle buttons by parameter key
let uiButtons = {};

// ============================================================
// 2. SETUP & INITIALIZATION
// ============================================================
// Initialize canvas, buffers, simulation grids, audio, webcam, ml5 HandPose, and UI
function setup() {
  // Create main p5.js canvas
  createCanvas(W, H);
  // Set pixel density to 1 for consistent buffer indexing
  pixelDensity(1);

  // Create offscreen trails buffer and clear to black
  trails = createGraphics(W, H);
  trails.pixelDensity(1);
  trails.background(0);

  // Create downscaled buffer for fast brightness sensing
  sense = createGraphics(W / SENSE_SCALE, H / SENSE_SCALE);
  sense.pixelDensity(1);

  // Create downscaled buffer for interference field rendering
  field = createGraphics(floor(W / 12), floor(H / 12));
  field.pixelDensity(1);

  // Create downscaled buffer for bloom glow rendering
  bloomG = createGraphics(floor(W / 6), floor(H / 6));
  bloomG.pixelDensity(1);

  // Compute grid column and row counts from canvas size
  cols = floor(W / CELL);
  rows = floor(H / CELL);
  // Allocate and randomize Game of Life grid
  grid = Array.from({ length: cols }, () => Array(rows).fill(0));
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) grid[x][y] = random() < 0.14 ? floor(random(360)) + 1 : 0;

  // Seed initial bacteria population
  seedBacteria(28);
  // Initialize p5.sound oscillator voices
  initVoices();

  // Initialize hand velocity vector
  hv = createVector(0, 0);
  // Start hidden webcam stream and mark camera ready on callback
  video = createCapture(VIDEO, () => { camReady = true; });
  video.size(320, 240);
  video.hide();

  // Initialize ml5.js HandPose detector if available
  if (typeof ml5 !== 'undefined' && ml5.handPose) {
    handPose = ml5.handPose({ flipped: true, maxHands: 1, modelType: 'lite' }, () => { handReady = true; });
  }

  // Build control buttons below canvas
  buildUI();
}

// Spawn up to n new bacteria at random positions
function seedBacteria(n) {
  // Loop n times to add bacteria up to MAX_BACTERIA
  for (let i = 0; i < n; i++) if (bacteria.length < MAX_BACTERIA) 
    bacteria.push(new Bacterium(random(W), random(H), random(360)));
}

// Clear visual entities, reset grid and trails, and stop active notes
function clearArt() {
  // Empty all active art entity and note glyph arrays
  bacteria = []; strips = []; particles = []; pulses = []; noteGlyphs = [];
  // Reset and re-randomize Game of Life grid
  grid = Array.from({ length: cols }, () => Array(rows).fill(0));
  // Randomly assign each cell to alive (random hue) or dead (0) with 14% chance of being alive
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) 
    grid[x][y] = random() < 0.14 ? floor(random(360)) + 1 : 0;
  // Clear trails buffer and re-seed bacteria
  trails.background(0);
  seedBacteria(25);
  // Reset key-press rate limit history
  keyPressTimes = [];
  // Release all held notes and stop active voices
  for (let m in held) noteOff(int(m));
  for (let v of voices) if (v.m >= 0) stopTone(v.m);
}

// ============================================================
// 3. MAIN LOOP (UPDATE + RENDER)
// ============================================================
// Main p5.js frame loop updating hand tracking, simulation, and canvas rendering
function draw() {
  // Advance time counter
  t += 0.016;

  // Smoothly interpolate hand position toward latest target
  if (hp && hpTarget) hp.lerp(hpTarget, 0.35);
  // Run HandPose detection at HAND_FPS intervals when ready and idle
  if (handReady && camReady && !detecting && millis() - lastDet > 1000 / HAND_FPS) {
    detecting = true; // Mark detection in progress to avoid overlapping calls
    lastDet = millis(); // Record timestamp of last detection attempt
    // Run HandPose detection on the current video frame and process results
    handPose.detect(video, results => { detecting = false; onHands(results); });
  }

  // Copy trails into sense buffer and load pixel array for brightness lookups
  sense.image(trails, 0, 0, sense.width, sense.height);
  sense.loadPixels();

  // Clear hand tracking state if no hand was seen recently
  if (millis() - lastHandSeen > 500) {
    // Reset hand tracking variables to avoid stale data
    hands = []; hp = null; hpTarget = null; prevHp = null; hv.mult(0);
    gest = 'none'; cand = 'none'; candN = 0;
  }

  // Update simulation state and render frame
  update();
  render();
}

// Advance auto-play, life grid, waves, note glyphs, strips, particles, and bacteria
function update() {
  // Trigger pentatonic notes automatically when auto-play is enabled
  if (P.auto && frameCount > autoTimer) {
    // Pentatonic scale intervals in semitones (C major pentatonic)
    let scaleNotes = [0, 2, 4, 7, 9, 11, 12, 5];
    // Randomly select a note from the pentatonic scale in the current octave
    let m = 12 * (kbOct + 1) + random(scaleNotes);
    // Play the note with random velocity and schedule its release after a random duration
    noteOn(m, random(0.45, 0.95));
    // Schedule note-off event after a random number of frames
    autoOffs.push({ m, at: frameCount + floor(random(20, 110)) });
    // Schedule the next auto-play note after a random interval
    autoTimer = frameCount + floor(random(1, 15));
  }

  // Release auto-play notes whose scheduled frame has arrived
  for (let i = autoOffs.length - 1; i >= 0; i--) {
    // Check if the current frame count has reached or exceeded the scheduled note-off frame
    if (frameCount >= autoOffs[i].at) { noteOff(autoOffs[i].m); autoOffs.splice(i, 1); }
  }

  // Step Game of Life grid every 6 frames and seed life every 90 frames
  if (frameCount % 6 === 0) stepGrid();
  if (frameCount % 90 === 0) seedLife(random(W), random(H), random(360), 3);

  // Decay and smooth interference and tunnel animation parameters
  // Gradually reduce field intensity
  fieldLevel = max(0.3, fieldLevel * 0.996);
  // Gradually reduce zoom kick effect
  zoomKick *= 0.95;
  // Advance tunnel phase with zoom kick influence
  tunnelPhase += 0.03 + zoomKick * 0.3;
  // Smoothly interpolate interference field frequencies
  f1 = lerp(f1, tf1, 0.05); f2 = lerp(f2, tf2, 0.05);
  // Smoothly interpolate tunnel center coordinates
  ctrX = lerp(ctrX, tcx, 0.04); ctrY = lerp(ctrY, tcy, 0.04);

  // Update expanding shockwave pulses and remove expired ones
  for (let i = pulses.length - 1; i >= 0; i--) {
    // Expand pulse radius and fade alpha, apply forces to nearby bacteria if push is true
    let p = pulses[i]; p.r += p.speed; p.a -= p.fade;
    if (p.push) for (let b of bacteria) {
      // Compute distance from pulse center to bacterium position
      let d = dist(b.pos.x, b.pos.y, p.x, p.y);
      if (abs(d - p.r) < 22 && d > 1) {
        // Apply repulsion force to bacterium away from pulse center
         b.applyForce(((b.pos.x - p.x) / d) * 0.6, ((b.pos.y - p.y) / d) * 0.6);
         // Increase bacterium energy and trigger glow effect
         b.energy += 0.012;
         // Mark bacterium to glow for visual feedback
         b.glow = 1; 
        }
    }
    // Remove pulse from array if fully faded
    if (p.a <= 0) pulses.splice(i, 1);
  }
  // Limit the number of active pulses to 60 for performance
  if (pulses.length > 60) pulses.splice(0, pulses.length - 60);

  // Update floating note labels and remove faded ones
  for (let i = noteGlyphs.length - 1; i >= 0; i--) {
    // Update position, alpha, and scale of each note glyph
    let ng = noteGlyphs[i];
    // Move glyph upward and apply slight horizontal oscillation
    ng.y -= ng.vy;
    // Apply horizontal oscillation based on sine wave and phase
    ng.x += sin(t * 2 + ng.ph) * 0.6;
    // Fade out glyph alpha and scale back to normal
    ng.alpha -= ng.fade;
    // Smoothly interpolate glyph scale back to 1
    ng.scale = lerp(ng.scale, 1, 0.12);
    // Remove glyph from array if fully faded
    if (ng.alpha <= 0) noteGlyphs.splice(i, 1);
  }

  // Update strips and pop expired unheld strips
  for (let i = strips.length - 1; i >= 0; i--) {
    // Update strip position, segments, and visual effects
    strips[i].update();
    // Remove strip from array if it is not held and has exceeded its lifespan
    if (!strips[i].held && strips[i].age > strips[i].life) { strips[i].pop(); strips.splice(i, 1); }
  }

  // Update particles and hatch dead particles
  for (let i = particles.length - 1; i >= 0; i--) {
    // Update particle position, velocity, and visual effects
    particles[i].update();
    // If particle is dead, hatch it into bacteria and remove from array
    if (particles[i].isDead()) { particles[i].hatch(); particles.splice(i, 1); }
  }

  // Handle collisions between particles
  for (let i = 0; i < particles.length; i++) {
    // Skip particles that are in cooldown to avoid repeated collisions
    let a = particles[i]; if (a.cool > 0) continue;
    // Check for collisions with subsequent particles in the array
    for (let j = i + 1; j < particles.length; j++) {
      // Skip particles that are in cooldown to avoid repeated collisions
      let b = particles[j]; if (b.cool > 0) continue;
      // Compute distance between particles a and b and check for overlap
      let dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y, minD = a.size + b.size;
      // If particles are overlapping, swap their velocities and create a visual pulse
      if (dx * dx + dy * dy < minD * minD) {
        // Compute collision strength based on combined velocity magnitudes
        let strength = constrain((a.vel.mag() + b.vel.mag()) / 6, 0.1, 1);
        // Swap velocities of the two particles to simulate elastic collision
        let vx = a.vel.x, vy = a.vel.y; a.vel.set(b.vel.x, b.vel.y); b.vel.set(vx, vy);
        // Set cooldown timers for both particles to prevent immediate re-collision
        a.cool = 20; b.cool = 20;
        // Create a visual pulse at the midpoint of the two particles with properties based on collision strength
        pulses.push({ x: (a.pos.x + b.pos.x) / 2, y: (a.pos.y + b.pos.y) / 2, r: 2, a: 120 + 80 * strength, 
          hue: (a.hue + b.hue) / 2, speed: 2 + 3 * strength, fade: 3, push: strength > 0.6 });
      }
    }
  }

  // Update bacteria with crowding pressure and spawn babies
  let pressure = constrain((bacteria.length - SOFT_CAP) / (MAX_BACTERIA - SOFT_CAP), 0, 1);
  // Create a temporary array to hold newly spawned baby bacteria
  let babies = [];
  // Update each bacterium and allow it to spawn babies into the temporary array
  for (let b of bacteria) b.update(bacteria, babies, pressure);
  // Remove dead bacteria from the main array and add newly spawned babies
  bacteria = bacteria.filter(b => b.alive);
  // Add all newly spawned baby bacteria to the main bacteria array
  for (let baby of babies) bacteria.push(baby);
  // If the total bacteria count is below 8, seed additional bacteria to maintain population
  if (bacteria.length < 8) seedBacteria(4);
}

// Render offscreen trails, camera feed, interference field, walls, life, bloom, and played notes
function render() {
  // Fade previous trail frame and draw new additive entities onto trails buffer
  // Fade trails buffer to black with alpha based on P.fade parameter
  trails.blendMode(BLEND); trails.noStroke(); trails.fill(0, P.fade); trails.rect(0, 0, W, H);
  // Draw strips, bacteria, particles, and shockwave pulses with additive blending
  trails.blendMode(ADD);
  // Render strips, bacteria, and particles onto the trails buffer
  for (let s of strips) s.show(trails);
  // Render bacteria and particles onto the trails buffer
  for (let b of bacteria) b.show(trails);
  // Render particles onto the trails buffer
  for (let p of particles) p.show(trails);
  // Render shockwave pulses with additive blending and color based on hue and alpha
  trails.noFill(); trails.strokeWeight(1.2);
  // Draw each pulse with three concentric circles for visual effect
  for (let p of pulses) for (let c = 0; c < 3; c++) { 
    // Set stroke color using HSV with hue offset for concentric circles and reduced alpha
    strokeHSV(trails, p.hue + (c - 1) * 14, 0.7, 1, p.a * 0.6);
    // Draw concentric circle for pulse with radius offset for visual layering
    trails.circle(p.x, p.y, p.r * 2 + (c - 1) * 3);
  }

  // Clear main canvas to black
  background(0);

  // Draw faint mirrored webcam background when enabled and ready
  if (P.cambg && camReady) {
    // Draw mirrored webcam feed with low opacity for subtle background effect
    push(); translate(W, 0); scale(-1, 1); tint(255, 35); image(video, 0, 0, W, H); noTint(); pop();
  }

  // Update and draw background interference field every 2nd frame
  if (P.field > 0.01) {
    if (frameCount % 2 === 0) drawField();
    // Draw interference field with opacity based on P.field parameter
    tint(255, 255 * P.field); image(field, 0, 0, W, H); noTint();
  }

  // Draw top/bottom walls with villi and live Game of Life cells
  drawWalls();
  drawLife();

  // Composite trails buffer and optional bloom glow layer
  blendMode(ADD); // Additive blending for trails and bloom
  image(trails, 0, 0); // Draw trails buffer onto main canvas
  if (P.bloom > 0.01) { // Draw bloom glow layer with intensity based on P.bloom parameter
    bloomG.image(trails, 0, 0, bloomG.width, bloomG.height);
    // Apply blur to bloom buffer for glow effect
    tint(255, 255 * min(1, P.bloom)); image(bloomG, 0, 0, W, H); noTint();
  }
  blendMode(BLEND); // Reset to normal blending mode for subsequent drawing

  // Render played note glyphs as part of the art and draw hand skeleton if enabled
  drawNoteArt();
  drawHandOverlay();
}

// Render floating musical note glyphs and active chord/note aura directly into the artwork
function drawNoteArt() {
  // Draw floating note labels spawned when notes are played
  for (let ng of noteGlyphs) {
    push(); // Save current drawing state
    translate(ng.x, ng.y); // Move to note glyph position
    scale(ng.scale); // Apply scaling for pop effect
    noFill(); // Disable fill for outer circle
    // Draw outer circle with hue based on note and alpha for fade effect
    strokeHSV(null, ng.hue, 0.85, 1, ng.alpha * 0.7);
    strokeWeight(1.5); // Set stroke weight for outer circle
    // Draw outer circle with radius oscillating based on sine wave for dynamic effect
    circle(0, 0, 44 + sin(t * 4 + ng.ph) * 4);
    noStroke(); // Disable stroke for inner circle and text
    // Draw inner filled circle with hue based on note and alpha for fade effect
    fillHSV(null, ng.hue + 20, 0.5, 1, ng.alpha);
    textAlign(CENTER, CENTER); // Center text alignment for note label
    textSize(22); // Set text size for note label
    text(ng.label, 0, 0); // Draw note label text at the center of the glyph
    pop();
  }

  // Draw subtle active note ring and name near the center-top of the artwork
  let activeNotes = Object.values(keyNotes);
  // Only draw the active note label if there are active notes or if it's not the first frame
  if (activeNotes.length > 0 || frameCount > 1) {
    // Get the pitch class of the last played note for color coding
    let pc = shownPc;
    // Compute hue based on pitch class for color coding
    let hue = (pc * 30 + 10) % 360;
    // Compute the note label using the NOTE_NAMES array and current keyboard octave
    let label = NOTE_NAMES[pc] + (kbOct - 3);
    push(); // Save current drawing state
    textAlign(CENTER, CENTER); // Center text alignment for note label
    textSize(18); // Set text size for note label
    noStroke(); // Disable stroke for text background
    // Draw a note label background with hue based on pitch class and alpha based on active notes
    fillHSV(null, hue, 0.75, 1, activeNotes.length > 0 ? 190 : 95);
    text(label, W / 2, 54); // Draw note label text at the center-top of the canvas
    pop(); // Restore previous drawing state
  }
}

// ============================================================
// 4. HAND GESTURE RECOGNITION & FORCES (ml5.js)
// ============================================================
// Process HandPose results to update wrist position, velocity, and fist/open gesture
function onHands(results) {
  // Update detected hands array with results from HandPose
  hands = results || [];
  // Reset hand state when no hands are present
  if (hands.length === 0) { hp = null; hpTarget = null; prevHp = null; hv.mult(0); gest = 'none'; cand = 'none'; candN = 0; return; }

  // Record timestamp of detected hand
  lastHandSeen = millis();
  // Extract wrist keypoint from detected hand and return if not found
  let pts = hands[0].keypoints, wrist = pts[0];
  if (!wrist) return;

  // Map wrist coordinates from camera space to canvas space
  let cur = createVector(map(wrist.x, 0, video.width || 320, 0, W), map(wrist.y, 0, video.height || 240, 0, H));
  // Smooth hand velocity vector
  if (prevHp) hv.lerp(p5.Vector.sub(cur, prevHp), 0.5); else hv.mult(0);
  // Update hand position target and initialize if necessary
  hpTarget = cur.copy();
  if (!hp) hp = cur.copy();
  prevHp = cur.copy();

  // Measure finger extension relative to palm size
  let palmRef = dist(wrist.x, wrist.y, pts[9].x, pts[9].y) || 1;
  // Count extended and curled fingers based on distance ratios of fingertip landmarks to palm reference
  let tips = [8, 12, 16, 20], extended = 0, curled = 0;
  for (let idx of tips) { // Check each fingertip landmark index
    let ratio = dist(wrist.x, wrist.y, pts[idx].x, pts[idx].y) / palmRef;
    if (ratio > 1.55) extended++;  // Finger is considered extended if ratio exceeds 1.55
    else if (ratio < 1.15) curled++; // Finger is considered curled if ratio is below 1.15
  }

  // Debounce candidate gesture over STABLE_FRAMES
  let prop = curled >= 3 ? 'fist' : extended >= 3 ? 'open' : 'partial';
  // Update candidate gesture count and confirm stable gesture after STABLE_FRAMES
  if (prop === cand) candN++; else { cand = prop; candN = 1; }
  // Confirm gesture change only if candidate gesture is stable for STABLE_FRAMES
  if (candN >= STABLE_FRAMES) {
    if (cand !== gest && (cand === 'fist' || cand === 'open')) 
      // Spawn a visual pulse at the hand position with properties based on the confirmed gesture
      pulses.push({ x: hp.x, y: hp.y, r: 0, a: 120, hue: cand === 'fist' ? 45 : 195, speed: 4, fade: 2.5, push: false });
    gest = cand; // Update confirmed gesture to the stable candidate gesture
  }
}

// Compute attraction or repulsion force at (x, y) from active hand gesture
function getHandForce(x, y) {
  // Return null if hand position, target, or gesture is not valid
  if (!hp || !hpTarget || hands.length === 0 || (gest !== 'fist' && gest !== 'open')) return null;
  // Compute distance and direction from hand position to (x, y)
  let dx = hp.x - x, dy = hp.y - y, d = sqrt(dx * dx + dy * dy) || 1;
  // Compute force magnitude and direction based on gesture type and distance
  if (gest === 'fist') {
    // For a fist gesture, apply attraction force within FIST_R radius and ignore if too close
    if (d > FIST_R || d < 12) return null;
    let p = 1 - d / FIST_R, f = p * p * 1.4;
    HF.fx = (dx / d) * f; HF.fy = (dy / d) * f; HF.p = p;
    return HF;
  } else {
    // For an open hand gesture, apply repulsion force within REP_R radius and ignore if too far
    if (d > REP_R) return null;
    let p = 1 - d / REP_R, f = p * p * 2.2;
    HF.fx = -(dx / d) * f + hv.x * p * 0.08; HF.fy = -(dy / d) * f + hv.y * p * 0.08; HF.p = p;
    return HF;
  }
}

// Draw detected hand skeleton, keypoints, and gesture radius on canvas
function drawHandOverlay() {
  // Return early if webcam background, hand detection, or hands are not ready
  if (!P.cambg || !handReady || hands.length === 0) return;
  // Extract hand keypoints and video dimensions for mapping to canvas
  let pts = hands[0].keypoints, vw = video.width || 320, vh = video.height || 240;

  // Draw lines connecting hand landmarks
  stroke(0, 255, 130, 140); strokeWeight(2.5);
  // Loop through CONNECTIONS array to draw lines between connected keypoints
  for (let c of CONNECTIONS) {
    let a = pts[c[0]], b = pts[c[1]];
    // Draw line between keypoints a and b if both are valid
    if (a && b) line(map(a.x, 0, vw, 0, W), map(a.y, 0, vh, 0, H), map(b.x, 0, vw, 0, W), map(b.y, 0, vh, 0, H));
  }

  // Draw circles at each hand keypoint
  noStroke(); // Set no stroke for keypoint circles
  for (let i = 0; i < pts.length; i++) {
    // Map keypoint coordinates from video space to canvas space
    let x = map(pts[i].x, 0, vw, 0, W), y = map(pts[i].y, 0, vh, 0, H);
    // Color keypoints differently based on their index for visual distinction
    fill([4, 8, 12, 16, 20].includes(i) ? color(255, 70, 70) : color(255, 240, 80));
    circle(x, y, 8); // Draw keypoint circle with radius 8
  }

  // Draw active gesture attraction or repulsion radius ring
  if (hp && (gest === 'fist' || gest === 'open')) {
    // Draw a semi-transparent ring around the hand position to indicate interaction radius
    noFill(); stroke(255, 70); strokeWeight(1);
    // Draw a circle representing the interaction radius based on the current gesture
    circle(hp.x, hp.y, (gest === 'fist' ? FIST_R : REP_R) * 2);
  }
}

// ============================================================
// 5. AUDIO (p5.sound), RATE LIMITER & KEYBOARD INPUTS
// ============================================================
function allowMusicalKeyPress(nowMs) {
  // Remove timestamps older than KEY_WINDOW_MS from the keyPressTimes array
  let cutoff = nowMs - KEY_WINDOW_MS;
  // Remove old key press timestamps to maintain a sliding window of recent presses
  while (keyPressTimes.length > 0 && keyPressTimes[0] <= cutoff) keyPressTimes.shift();
  // If the number of key presses in the current window exceeds the maximum allowed, return false
  if (keyPressTimes.length >= MAX_KEY_PRESSES_PER_WINDOW) return false;
  // Record the current key press timestamp in the keyPressTimes array
  keyPressTimes.push(nowMs);
  return true; // Allow this key press since it is within the allowed rate limit
}

// m is midiNote
// vel is velocity
// v is voice/selectedVoice
// x is candidateVoice
// Unlock Web Audio context on first interaction via p5.sound
function unlockAudio() {
  if (!audioStarted) {
    audioStarted = true; // Mark audio as started to prevent repeated unlocking
    userStartAudio(); // Resumes the browser's Web Audio API upon the user's first key press
  }
}

// Create fixed pool of reusable musical notes for playback
function initVoices() {
  if (typeof p5.Oscillator === 'undefined') return;
  for (let i = 0; i < NUM_VOICES; i++) {
    // Loops NUM_Voices times allows sketch to play up to NUM_Voices notes simultaneously and independently
    // Sound generator layers 2 different sound waves together every time a musical note is called
    // First oscillator plays a triangle-shaped sound wave, which sounds warm, hollow, and woodwind-like
    // Second oscillator plays a sine wave, which is a pure, smooth sound wave like a gentle whistle
    let o1 = new p5.Oscillator('triangle'), o2 = new p5.Oscillator('sine');
    // Oscillators remain active in memory and ready to play immediately without lag
    o1.amp(0); o2.amp(0); o1.start(); o2.start();
    // Each pushed object tracks which musical note is playing, last trigger time, and release time
    voices.push({ o1, o2, m: -1, t: 0, rel: 0 });
  }
}

// Start or retune a synth voice for MIDI note m and velocity vel
function playTone(m, vel) {
  // Do nothing if sound is globally off or no voices were initialised
  if (!P.sound || voices.length === 0) return;
  unlockAudio();
  // Reuse existing voice for note, or pick longest-silent / oldest voice
  let v = voices.find(x => x.m === m);
  // If no voice playing note, release note
  if (!v) {
    for (let x of voices) if (x.m < 0 && (!v || x.rel < v.rel)) v = x;
    // Voice stealing (pool exhausted)
    if (!v) { v = voices[0]; for (let x of voices) if (x.t < v.t) v = x; }
  }
  // Converts an integer MIDI note number, compute target amplitude from velocity
  let freq = midiToFreq(m), peak = 0.05 + 0.12 * vel;
  // Assigns selected voice to a MIDI note m
  v.m = m; v.t = millis();
  // Gives o1 the fundamental frequency, o2 a frequency one octave higher
  v.o1.freq(freq); v.o2.freq(freq * 2);
  // Reaches percentage of peak volume within certain time
  v.o1.amp(peak * 1, 0.02); v.o2.amp(peak * 0.35, 0.02);
}

// Fade out synth voice playing MIDI note m
function stopTone(m) {
  let v = voices.find(x => x.m === m);
  if (!v) return;
  // Matching voice freed and recorded
  v.m = -1; v.rel = millis();
  // Volume fades on release to prevent audio clicks
  v.o1.amp(0, 0.2); v.o2.amp(0, 0.2);
}

// Play MIDI note, spawn visual strip, burst particles/bacteria/life, and add floating note glyph
function noteOn(note, vel = 0.8, x, y) {
  // Update a synth voice and start the tone
  playTone(note, vel);
  if (held[note]) return null; // Already active

  // Derive pitch class, register, hue, and default coordinates
  let pc = ((note % 12) + 12) % 12;
  let reg = constrain(map(note, 48, 84, 0, 1), 0, 1);
  let hue = (pc * 30 + 10) % 360;
  shownPc = pc; // Stores current note name for display
  // Spawn position
  // Place x by pitch class across most of the canvas width
  if (x === undefined) x = map(pc, 0, 11, W * 0.1, W * 0.9);
  // Place y near vertical center with randomness
  if (y === undefined) y = H / 2 + random(-100, 100);

  // Add floating note glyph as part of the artwork
  let octNum = floor(note / 12) - 1;
  noteGlyphs.push({ x, y, label: NOTE_NAMES[pc] + octNum, hue, alpha: 240, vy: 0.7 + vel * 0.8, fade: 2.2, scale: 1.35, ph: random(TWO_PI) });

  // Recycle oldest strip if MAX_STRIPS is reached
  if (strips.length >= MAX_STRIPS) { strips[0].pop(); strips.splice(0, 1); }
  // Creates a Strip tied to a note and its visual/audio parameters
  let s = new Strip(note, hue, reg, vel, x, y);
  // Adds to render / update list and records it
  strips.push(s); held[note] = s;

  // Burst particles, bacteria, life cells, and shockwave pulse
  // Particles: 6 + floor(vel*10) particles (velocity-scaled), capped by MAX_PARTICLES
  for (let k = 0; k < floor(6 + vel * 10); k++)
     if (particles.length < MAX_PARTICLES)
       particles.push(new Particle(x, y, hue, true));
  // Bacteria: 2 new bacteria placed at small random offsets around the point, capped by MAX_BACTERIA
  for (let k = 0; k < 2; k++) {
     let a = random(TWO_PI), d = random(35); 
     if (bacteria.length < MAX_BACTERIA) 
      bacteria.push(new Bacterium(x + cos(a) * d, y + sin(a) * d, hue)); 
  }
  // Injects activity into the cellular system
  seedLife(x, y, hue, 3);
  // Adds an expaning pulse object where radius r starts at 0, with alpha/speed/fade/push behavior for ripple-like visuals
  pulses.push({ x, y, r: 0, a: 150, hue, speed: 5, fade: 1.8, push: true });

  // Update wave colors and targets
  hueB = hueA; hueA = hue; // Hue history
  // Sets target/field frequencies
  tf1 = 0.02 + pc * 0.006; tf2 = 3 + (pc % 6);
  // Raises fieldlevel
  fieldLevel = max(fieldLevel, 0.5 + 0.5 * vel);
  // Triggers a zoom effect when a note is pressed
  zoomKick = 1; tcx = x; tcy = y;
  // Returns the created strip or null
  return s;
}

// Release held note and mark its strip for decay
function noteOff(note) {
  stopTone(note); // Release audio voice
  let s = held[note];
  if (!s) return;
  // Removes associated visual strip from held if present
  s.release(); delete held[note];
}

// Toggle a parameter in P and update button text, active class, and master volume
function toggleParam(keyName) {
  P[keyName] = !P[keyName];
  if (uiButtons[keyName]) {
    // Button labels
    let labels = { auto: 'Auto Play', cambg: 'Webcam Background', sound: 'Sound' };
    uiButtons[keyName].html(labels[keyName] + (P[keyName] ? ' ON' : ' OFF'));
    if (P[keyName]) uiButtons[keyName].addClass('on'); else uiButtons[keyName].removeClass('on');
  }
  if (keyName === 'sound') {
    if (P.sound) unlockAudio();
    if (typeof masterVolume === 'function') masterVolume(P.sound ? 1 : 0);
  }
}

// Handle p5.js key press events for clearing art, octave shifts, and rate-limited notes
function keyPressed() {
  unlockAudio();
  if (key === ' ') { clearArt(); return false; }
  // Turns keyboard inputs into octave changes, kbOct is the original keyboard octave (initialized to 4)
  let k = key.toLowerCase();
  // z descrease kbOct but not below 0
  if (k === 'z') kbOct = max(0, kbOct - 1);
  // x increases kbOct but not above 8
  else if (k === 'x') kbOct = min(8, kbOct + 1);
  // Play a mapped note key
  else if (KEY_MAP[k] !== undefined && keyNotes[k] === undefined) {
    if (!allowMusicalKeyPress(millis())) return;
    // Compute MIDI Note
    keyNotes[k] = 12 * (kbOct + 1) + KEY_MAP[k];
    // Store and trigger
    noteOn(keyNotes[k], kbVel);
  }
}

// Handle p5.js key release events to stop active musical notes
function keyReleased() {
  let k = key.toLowerCase();
  if (keyNotes[k] !== undefined) { noteOff(keyNotes[k]); delete keyNotes[k]; }
}

// ============================================================
// 6. VISUAL GENERATIVE CLASSES (BACTERIUM, STRIP, PARTICLE)
// ============================================================
// Autonomous organism that flocks, senses light, eats life cells, divides, and emits pulses
class Bacterium {
  // Construct bacterium at (x, y) with initial hue
  constructor(x, y, hue) {
    // Initializes a bacterium at position (x, y) with a given hue
    // Stores its current position, assigns a random movement direction, initializes acceleration to zero
    this.pos = createVector(x, y); this.vel = p5.Vector.random2D(); this.acc = createVector(0, 0);
    // Stores its color, assigns a random size between 5 and 11, generates a random animation phase
    // Chooses between 3-6 membrane lobes
    this.hue = hue; this.size = random(5, 11); this.ph = random(TWO_PI); this.lobes = floor(random(3, 7));
    this.energy = 1; // Sets initial energy
    this.life = 255; // Sets initial lifespan and opacity
    this.glow = 0; // Initializes glow intensity
    this.alive = true; // Marks bacterium as alive
    this.maxSpeed = 2.2; // Sets maximum movement speed
    this.maxForce = 0.28; // Stores maximum steering force
  }

  // Accumulate acceleration force (fx, fy)
  // Adds horizontal acceleration fx
  // Adds vertical acceleration fy
  applyForce(fx, fy) { this.acc.x += fx; this.acc.y += fy; }

  // Apply separation, alignment, and cohesion forces from nearby bacteria
  flock(all) {
    // Calculates flocking behavior using nearby bacteria
    // Skip flocking if disabled
    if (P.flock <= 0.01) return;
    // Accumulates separation forces
    // Accumulates neighboring velocities
    // Accumulates neighboring positions
    // Counts nearby bacteria
    let sx = 0, sy = 0, ax = 0, ay = 0, cx = 0, cy = 0, n = 0;
    for (let o of all) {
      // Examines every bacterium in the population
      if (o === this) continue; // Ignore
      // Calculates horizontal, vertical and squared distance
      let dx = o.pos.x - this.pos.x, dy = o.pos.y - this.pos.y, d2 = dx * dx + dy * dy;
      if (d2 > 3600) continue; //Ignores neighbors farther than 60 pixels
      // Counts neighboring bacterium
      // Adds horizontal and vertical velocity, horizontal and vertical position
      n++; ax += o.vel.x; ay += o.vel.y; cx += o.pos.x; cy += o.pos.y;
      // Creates separation when another bacterium is nearby
      if (d2 < 784) { sx -= dx; sy -= dy; } // Pushes away horizontally and vertically
    }
    if (!n) return; // Stops if no neighbors are found
    let f = P.flock * 0.04; // Calculates flocking strength

    // Combines alignment, cohesion, and separation forces
    this.applyForce(
      ((ax / n - this.vel.x) +
       (cx / n - this.pos.x) * 0.02 +
       sx * 0.05) * f, // Calculates horizontal flocking force

      ((ay / n - this.vel.y) +
       (cy / n - this.pos.y) * 0.02 +
       sy * 0.05) * f // Calculates vertical flocking force
    );
  }

  // Update movement, sensing, feeding, aging, reproduction, and death
  update(all, babies, pressure) {
    this.flock(all); // Applies flocking behavior
    // Calculates environmental noise for organic movement
    let n = noise(this.pos.x * 0.004, this.pos.y * 0.004, t * 0.3);
    // Applies environmental wind and oscillation forces
    this.applyForce(
      (n * 2 - 0.6) * 0.04 * P.wind +
      0.02 * sin(this.pos.x * 0.013 - t * 1.8),

      (noise(this.ph, t * 0.6) - 0.5) *
      0.04 * P.wind
    );
    // Apply hand gesture force if active
    let hf = getHandForce(this.pos.x, this.pos.y);
    if (hf) {
      this.applyForce(hf.fx * 0.5, hf.fy * 0.5); // Applies hand force
      this.glow = max(this.glow, hf.p); // Increases glow intensity
    }

    // Updates velocity using accumulated acceleration
    this.vel.add(this.acc);
    // Applies slight movement friction
    this.vel.mult(0.98);
    // Measures local brightness
    let r = brightAt(this.pos.x, this.pos.y);
    // Rotates movement toward brighter areas with random variation
    this.vel.rotate((r - 0.3) * P.gain * 0.25 + random(-0.08, 0.08));
    // Restricts movement speed
    this.vel.setMag(constrain(this.vel.mag(), 0.8, this.maxSpeed));
    // Updates position and resets acceleration
    this.pos.add(this.vel); this.acc.mult(0);

    // Wrap around horizontal and vertical canvas boundaries
    if (this.pos.x < 0) this.pos.x = W; if (this.pos.x > W) this.pos.x = 0;
    if (this.pos.y < 0) this.pos.y = H; if (this.pos.y > H) this.pos.y = 0;

    // Converts position into Game of Life grid coordinates
    let gx = floor(this.pos.x / CELL), gy = floor(this.pos.y / CELL);
    // Checks whether the bacterium is standing on a living cell
    if (gx >= 0 && gy >= 0 && gx < cols && gy < rows && grid[gx][gy]) {
      this.energy += 0.02; // Gains energy from consuming a cell
      if (random() < 0.05) grid[gx][gy] = 0; // Has a 5% chance to remove that cell
    }

    // Update energy, lifespan, and glow decay
    this.energy += r * 0.01 - 0.003;
    this.life -= 0.14 + pressure * 0.45;
    this.glow *= 0.93;

    // Reproduces a baby bacterium when energy exceeds the required threshold
    if (this.energy > 1.8 && bacteria.length + babies.length < MAX_BACTERIA) {
      // Creates a new bacterium near the parent
      babies.push(
        new Bacterium(this.pos.x, this.pos.y, this.hue + random(-25, 25))
      );
      this.energy = 0.9; // Reduces parent's energy after reproduction
    }
    // Checks whether the bacterium has died
    if (this.energy <= 0 || this.life <= 0) {
      this.alive = false; // Marks it as dead
      // Creates a shockwave at its death position
      pulses.push({
        x: this.pos.x, y: this.pos.y, r: this.size,
        a: 140, hue: this.hue, speed: 1.6, fade: 4, push: false
      });
    }
  }

  // Draws the bacterium's membrane, internal rings, and nucleus
  show(g) {
    let a = this.life; // Uses lifespan as opacity
    let x = this.pos.x, y = this.pos.y; // Gets current position
    // Calculates a pulsing radius based on time and energy
    let r = this.size * (1 + 0.12 * sin(t * 3 + this.ph)) * (0.6 + min(this.energy, 1.5) * 0.5);
    // Calculates chromatic outline offset
    let ab = 1.5 + this.glow * 4;
    // Draw 3 chromatic offset outer wobbly rings
    g.noFill(); g.strokeWeight(1.2);
    for (let c = 0; c < 3; c++) {
      // Applies different hues to create a chromatic effect
      strokeHSV(g, this.hue + (c - 1) * 14, 0.8, 1, a * 0.45 + this.glow * 80);
      // Draws the distorted outer membrane
      wobblyRing(g, x + (c - 1) * ab, y, r, r * 0.18, this.lobes, this.ph);
    }
    // Draw nested inner rings inside the bacterium
    drawRings(g, x, y, r * 0.6, 2, 2, {
       hue: this.hue + 40, ratio: map(sin(t * 0.6 + this.ph), -1, 1, 0.42, 0.55),
       rot: t * 0.6, kids: 3, fa: a / 255, ph: this.ph
      });
    // Draw glowing nucleus and bright core
    g.noStroke(); fillHSV(g, this.hue + 25, 0.5, 1, a * 0.3 + this.glow * 100); g.circle(x, y, r * 0.5);
    g.fill(255, 255, 235, a * 0.4 * INK); g.circle(x, y, max(2, r * 0.2));
  }
}

// Note-driven ribbon trail with bubbles, recursive rings, and branching tendrils
class Strip {
  // Construct strip from MIDI note, hue, register, velocity, and start position (x, y)
  constructor(note, hue, reg, vel, x, y) {
    this.note = note; // Stores the MIDI note number
    this.hue = hue; // Stores the strip's main color
    this.vel = vel; // Stores MIDI velocity
    // Converts musical register into ribbon width
    // Higher register produces narrower ribbons
    this.w = map(reg, 0, 1, 20, 8);
    // Converts musical register into movement speed
    this.sp = map(reg, 0, 1, 1.1, 2.1);
    // Stores the starting horizontal and vertical position
    this.x = x; this.y = y;
    // Assigns a random initial movement angle
    this.a = random(TWO_PI);
    // Creates the trail array and stores the first position
    this.pts = [{ x, y }];
    // Indicates that the MIDI note is currently held
    this.held = true;
    // Tracks how many frames the strip has existed and assigns random lifespan between 700 and 1100 frames
    this.age = 0; this.life = random(700, 1100);
    // Sets the maximum number of trail points
    this.len = MAX_LEN;
    // Creates a random phase for noise and animation
    this.ph = random(1000);
    // Calculates minimum holding time based on MIDI velocity
    this.minHold = 60 + vel * 60;
    // Indicates whether a MIDI note release has been requested
    this.wantRelease = false;
    // Initializes a cooldown counter and stores age when the strip is released
    this.cool = 0; this.holdAge = 0;
  }

  // Requests the strip to release when its MIDI note is released
  release() { this.wantRelease = true; } // Activates the release request

  // Advance strip head, steering, collisions, spine points, and trailing particles
  update() {
    this.age++; // Increases the strip's age by one frame
    // Transition from held to released
    // Release occurs after the minimum hold duration or after 1200 frames
    // Sets the released trail length, with a minimum of six points
    if (this.held && ((this.wantRelease && this.age >= this.minHold) || this.age > 1200)) 
      { this.held = false; this.holdAge = this.age; this.len = max(this.pts.length, 6); }

    // Samples brightness at a position 20 pixels ahead of the strip
    let r = brightAt(this.x + cos(this.a) * 20, this.y + sin(this.a) * 20);
    // Adjusts the movement direction using brightness and Perlin noise
    this.a += (r - 0.3) * P.gain * 0.22 + (noise(this.ph, t * 0.6) - 0.5) * 0.35;

    // Calculates horizontal wind using the noise flow field
    let wx = (noise(this.x * 0.004, this.y * 0.004, t * 0.3) * 2 - 0.6) * 0.9 * P.wind;
    // Calculates vertical wind using Perlin noise
    let wy = (noise(this.ph, t * 0.6) - 0.5) * 0.45 * P.wind;
    // Held strips move faster than released strips
    let spd = this.held ? this.sp * 2.0 : this.sp;
    // Updates horizontal and vertical position using direction, speed, and wind
    this.x += cos(this.a) * spd + wx; this.y += sin(this.a) * spd + wy;
    // Checks for hand interaction at the strip's current position
    let hf = getHandForce(this.x, this.y);
    // Applies external hand movement if a hand force exists
    if (hf) { this.x += hf.fx * 1.2; this.y += hf.fy * 1.2; }

    // Bounce off horizontal and vertical boundaries
    if (this.x < 0 || this.x > W) { this.a = PI - this.a; this.x = constrain(this.x, 0, W); }
    if (this.y < 0 || this.y > H) { this.a = -this.a; this.y = constrain(this.y, 0, H); }

    // Gets the most recently stored trail point
    let last = this.pts[this.pts.length - 1];
    // Adds a new trail point only when the strip has moved more than 7 pixels
    if (dist(last.x, last.y, this.x, this.y) > 7) {
      // Stores the strip's current position in the trail
      this.pts.push({ x: this.x, y: this.y });
      // Removes the oldest trail point if the maximum length is exceeded
      if (this.pts.length > (this.held ? MAX_LEN : this.len)) this.pts.shift();
    }

    // Spawn trailing particles periodically
    // Held strips generate particles more frequently than released strips
    if (frameCount % (this.held ? 5 : 16) === 0 && particles.length < MAX_PARTICLES) {
      // Creates a particle at the strip's current position
      // Hue is randomly varied by up to 30 degrees
      particles.push(new Particle(this.x, this.y, this.hue + random(-30, 30)))
    };
    this.cool--; // Decreases the cooldown counter
  }

  // Render tapered chromatic ribbon, internal bubbles, head rings, and tendrils on buffer g
  show(g) {
    // References the strip's stored trail points and gets total number of trail points
    let p = this.pts, n = p.length;
    // Skips drawing if there are fewer than 3 points
    if (n < 3) return;
    // Calculates strip opacity
    // Held strips remain fully visible
    // Released strips gradually fade based on age and lifespan
    // MIDI velocity also influences the final opacity
    let fa = (this.held ? 1 : constrain((this.life - this.age) / 60, 0, 1)) * (0.6 + 0.4 * this.vel);
    // Stores the left-side and right-side ribbon boundary points
    // Determines the horizontal separation of chromatic outlines
    let L = [], R = [], ab = 1.5 + (this.held ? 2 : 0);

    // Calculates the left and right boundaries of the ribbon
    for (let k = 0; k < n; k++) {
      // Gets the previous and next trail points
      // Boundary checks prevent accessing invalid array positions
      let a = p[max(k - 1, 0)], b = p[min(k + 1, n - 1)];
      // Calculates the direction perpendicular to the trail
      let ang = atan2(b.y - a.y, b.x - a.x) + HALF_PI;
      // Calculates ribbon width at the current trail point
      // The sine function tapers the ribbon near its ends
      // Another sine function creates subtle width animation
      let wd = this.w * pow(sin(PI * (k + 0.5) / n), 0.45) * (1 + 0.1 * sin(t * 3 + k * 0.4 + this.ph));
      // Calculates and stores the left and right boundary point
      // The third array value stores the local ribbon width
      L.push([p[k].x + cos(ang) * wd, p[k].y + sin(ang) * wd, wd]);
      R.push([p[k].x - cos(ang) * wd, p[k].y - sin(ang) * wd]);
    }

    // Draw 3 slightly offset chromatic shifted ribbon outlines
    g.noFill(); // Prevents the ribbon outlines from being filled
    g.strokeWeight(1.4); // Sets the ribbon outline thickness
    // Repeats the drawing process 3 times for color separation
    for (let c = 0; c < 3; c++) {
      // Assigns a slightly different hue to each ribbon outline
      strokeHSV(g, this.hue + (c - 1) * 14, 0.75, 1, 130 * fa);
      g.beginShape(); // Begins drawing the ribbon polygon
      // Draws the left boundary from the first point to the last point
      for (let k = 0; k < n; k++) g.vertex(L[k][0] + (c - 1) * ab, L[k][1]);
      // Draws the right boundary in reverse order
      // This connects both sides and forms a closed ribbon
      for (let k = n - 1; k >= 0; k--) g.vertex(R[k][0] + (c - 1) * ab, R[k][1]);
      g.endShape(CLOSE); // Closes the ribbon polygon
    }

    // Draws small circular bubbles along the ribbon's center
    // Every fifth interior trail point receives a bubble
    for (let k = 1; k < n - 1; k += 5) {
      // Calculates bubble radius using local ribbon width and noise
      // Creates a gradual hue variation along the ribbon
      let r = L[k][2] * (0.55 + 0.35 * noise(k * 0.3, this.ph)), hk = this.hue + 60 * k / n;
      g.noFill(); // Disables filling for the bubble outlines
      g.strokeWeight(1); // Sets bubble outline thickness
      // Draws 3 chromatic outlines around each bubble
      for (let c = 0; c < 3; c++) {
        // Sets the hue and transparency of each bubble outline
        strokeHSV(g, hk + (c - 1) * 14, 0.7, 1, 90 * fa);
        // Draws a slightly offset circular outline
        g.circle(p[k].x + (c - 1) * 1.5, p[k].y, r * 1.4);
      }
      g.noStroke(); // Removes outlines before drawing the filled bubble
      fillHSV(g, hk + 20, 0.8, 1, 70 * fa); // Sets the bubble's inner color
      g.circle(p[k].x, p[k].y, r * 0.7); // Draws the filled inner bubble
      // Sets a pale color for the bubble's reflective highlight
      g.fill(255, 255, 235, 110 * fa * INK);
      // Draws a small highlight slightly above and to the right
      g.circle(p[k].x + r * 0.15, p[k].y - r * 0.15, max(2, r * 0.25));
    }

    // Determines how long the strip has been held
    // Uses current age while held and recorded hold age after release
    let hold = this.held ? this.age : this.holdAge;
    // Draws recursively nested rings around the strip's head
    // Calculates ring size based on ribbon width and holding time
    // Determines recursion depth, limited between 1 and 3
    // Sets the maximum recursion level
    // Supplies visual settings for the nested ring generator
    // Animates the size ratio of child rings
    // Rotates the rings continuously
    // Rotation direction depends on the strip's random phase
    // Creates 3 child rings at each recursion level
    // Passes the calculated transparency and strip's animation phase
    drawRings(
      g, p[n - 1].x, p[n - 1].y, 
      (this.w * 1.3 + min(hold, 240) * 0.08) * (0.7 + 0.3 * fa),
       constrain(1 + floor(hold / 60), 1, 3), 
       constrain(1 + floor(hold / 60), 1, 3), 
       { hue: this.hue, ratio: map(sin(t * 0.6 + this.ph), -1, 1, 0.42, 0.52), 
        rot: t * 0.25 * (this.ph % 2 < 1 ? 1 : -1), kids: 3, fa, ph: this.ph });
    // Sets the color of the branching tendril
    strokeHSV(g, this.hue, 0.6, 1, 80 * fa);
    g.strokeWeight(1); // Sets tendril line thickness
    // Draws branching tendrils from the strip's head
    branch(g, p[n - 1].x, p[n - 1].y, this.a, this.w * 0.9, 3);
  }

  // Burst strip points into pulses, bacteria, Game of Life cells, and particles
  pop() { // Processes every tenth point along the strip's trail
    for (let k = 0; k < this.pts.length; k += 10) {
      // Gets the current trail point, creates a hue gradient based on trail position
      let q = this.pts[k], h = this.hue + 60 * k / this.pts.length;
      // Creates a shockwave pulse at the selected trail point
      // Pulse horizontal, vertical position, initial pulse radius and opacity
      // Pulse color, expansion speed, fading rate
      // Disables physical pushing of other objects
      pulses.push({ x: q.x, y: q.y, r: this.w * 0.6, a: 140, hue: h, speed: 1.6, fade: 4, push: false });
      // Creates a bacterium if the population limit allows it
      if (bacteria.length < MAX_BACTERIA) bacteria.push(new Bacterium(q.x, q.y, h));
      seedLife(q.x, q.y, h, 1); // Seeds new Game of Life cells around the trail point
      // Creates a burst particle if the particle limit allows it
      if (particles.length < MAX_PARTICLES) particles.push(new Particle(q.x, q.y, h, true));
    }
  }
}

// Drifting or bursting particle that interacts with forces, bounces, and hatches on expiry
class Particle {
  // Construct particle at (x, y) with hue and optional burst velocity
  constructor(x, y, hue, burst = false) {
    // Creates a vector to store particle position
    // Generates a random movement direction
    // Burst particles receive higher initial speed than normal particles
    this.pos = createVector(x, y); this.vel = p5.Vector.random2D().mult(burst ? random(2, 5.5) : random(0.3, 1.5));
    // Stores the particle's color hue
    // Sets initial particle opacity and lifespan
    // Assigns a random particle size
    // Initializes the particle collision cooldown
    this.hue = hue; this.lifespan = 255; this.size = random(3, 7); this.cool = 0;
  }

  // Update particle motion, hand force, boundary bounce, lifespan, and collision cooldown
  update() {
    // Adds horizontal acceleration using the noise-based wind field
    // Random variation creates irregular organic movement
    this.vel.x += 0.03 * (noise(this.pos.x * 0.004, this.pos.y * 0.004, t * 0.3) * 2 - 0.6) * P.wind + random(-0.03, 0.03);
    this.vel.y += random(-0.03, 0.03); // Adds small random vertical movement
    let hf = getHandForce(this.pos.x, this.pos.y); // Checks whether a hand is applying force near the particle
    // Applies hand interaction when a hand force is detected
    if (hf) { this.vel.x += hf.fx * 0.4; this.vel.y += hf.fy * 0.4; }
    this.vel.mult(0.99); // Applies friction to gradually reduce particle speed
    this.pos.add(this.vel); // Updates particle position using its velocity
    // Reverses horizontal and vertical velocity when hitting the canvas boundaries
    if (this.pos.x < 0 || this.pos.x > W) this.vel.x *= -1;
    if (this.pos.y < 0 || this.pos.y > H) this.vel.y *= -1;
    // Keeps the particle position inside the canvas
    this.pos.x = constrain(this.pos.x, 0, W); this.pos.y = constrain(this.pos.y, 0, H);
    // Gradually decreases particle lifespan and cooldown counter
    this.lifespan -= 0.5; this.cool--;
  }

  // Return true when particle lifespan has run out
  isDead() { return this.lifespan <= 0; }

  // Possibly spawn a bacterium and seed a Game of Life cell when dead
  hatch() { // There is a 25% chance of generating a bacterium
    // Randomly generates a bacterium if the population limit allows it
    // Creates a new bacterium at the particle's final position
    if (random() < 0.25 && bacteria.length < MAX_BACTERIA) bacteria.push(new Bacterium(this.pos.x, this.pos.y, this.hue));
    seedLife(this.pos.x, this.pos.y, this.hue, 1); // Seeds Game of Life cells using the particle's position and hue
  }

  // Draw chromatic halos and glowing core on buffer g
  show(g) {
    let a = this.lifespan; // Uses remaining lifespan as drawing opacity
    g.noFill(); // Disables shape filling for the outer halos
    g.strokeWeight(1); // Sets the thickness of the halo outlines
    strokeHSV(g, this.hue - 12, 0.8, 1, a * 0.9); // Draws the first chromatic halo slightly to the left
    g.circle(this.pos.x - 1, this.pos.y, this.size * 2); // Creates the left-offset circular halo
    strokeHSV(g, this.hue + 12, 0.8, 1, a * 0.9); // Draws the second chromatic halo slightly to the right
    g.circle(this.pos.x + 1, this.pos.y, this.size * 2); // Creates the right-offset circular halo
    g.noStroke(); // Removes outlines before drawing the particle core
    fillHSV(g, this.hue + 20, 0.5, 1, a); // Sets the particle's central fill color
    g.circle(this.pos.x, this.pos.y, this.size); // Draws the glowing central particle body
  }
}

// ============================================================
// 7. VISUAL GENERATORS & COLOR UTILITIES
// ============================================================
// Draws a closed circular ring with animated irregular edges
// The ring uses sine-wave modulation to create an organic appearance
// Parameters:
// g     = graphics buffer used for drawing
// cx    = horizontal center position
// cy    = vertical center position
// rad   = base ring radius
// amp   = amplitude of the edge distortion
// freq  = number of distortion waves around the ring
// phase = animation phase offset
function wobblyRing(g, cx, cy, rad, amp, freq, phase) {
  g.beginShape(); // Begins a new custom polygon
  // Samples the circumference at 30-degree intervals
  for (let i = 0; i < 360; i += 30) {
    let ang = radians(i); // Converts the current angle from degrees to radians
    // Modifies the base radius using a time-dependent sine wave
    let a = rad + sin(ang * freq + phase + t * 1.8) * amp;
    // Calculates the horizontal and vertical coordinate of the ring vertex
    // Adds the calculated vertex to the ring shape
    g.vertex(cx + cos(ang) * a, cy + sin(ang) * a); }
  g.endShape(CLOSE); // Connects the final vertex to the first vertex
}

// Generates recursively branching tendrils
// Each branch splits into two smaller branches
// The branches gradually become shorter at every recursion level
// Parameters:
// x   = starting horizontal position
// y   = starting vertical position
// a   = current branch angle
// len = current branch length
// d   = remaining recursion depth
function branch(g, x, y, a, len, d) {
  if (!d) return; // Stops recursion when no depth remains
  // Calculates the horizontal and vertical endpoint of the current branch
  // Creates a small animated angular variation
  let x2 = x + cos(a) * len, y2 = y + sin(a) * len, w = sin(t * 1.8 + x) * 0.3;
  g.line(x, y, x2, y2); // Draws the current branch segment
  // Generates the first child branch with a positive angular offset
  // Its length is reduced to 65% of the parent branch
  branch(g, x2, y2, a + 0.5 + w, len * 0.65, d - 1);
  // Generates the second child branch with a negative angular offset
  // Both child branches originate from the same endpoint
  branch(g, x2, y2, a - 0.5 + w, len * 0.65, d - 1);
}

// Draws multiple levels of nested and orbiting elliptical rings
// Each ring can generate smaller child rings around its circumference
// Animation is controlled by time, rotation, hue, and phase
// Parameters:
// x     = center horizontal position
// y     = center vertical position
// r     = current ring radius
// depth = remaining recursion depth
// top   = original maximum recursion depth
// p     = object containing visual configuration
function drawRings(g, x, y, r, depth, top, p) {
  if (!depth) return; // Stops recursion when the remaining depth reaches zero
  // Calculates the current recursion level
  let level = top - depth;
  // Gradually decreases line thickness for deeper rings
  let sw = map(level, 0, max(top, 1), 2.0, 0.6);
  // Gradually decreases ring opacity at deeper levels
  // Multiplies opacity by the supplied fade amount
  let al = map(level, 0, max(top, 1), 140, 50) * p.fa;
  let h = p.hue + level * 22; // Calculates the hue for the current recursion level
  let br = 1 + 0.07 * sin(t * 2.4 + level * 1.7 + p.ph); // Creates a subtle animated expansion and contraction
  g.strokeWeight(sw); // Applies the calculated line thickness
  if (level === 0) { // Checks whether the current ring is the outermost ring
    g.noStroke(); // Draws a faint filled elliptical background
    fillHSV(g, h + 30, 0.6, 1, 14 * p.fa);
    g.ellipse(x, y, r * 2 * br, r * 2 / br); // Draws the softly colored elliptical center
    g.noFill(); // Switches to outline-only rendering
    // Draws 3 chromatically separated elliptical outlines
    for (let c = 0; c < 3; c++) { 
      // Applies a different hue to each outline
      strokeHSV(g, h + (c - 1) * 14, 0.8, 1, al); 
      // Draws the slightly offset ellipse
      g.ellipse(x + (c - 1) * 1.5, y, r * 2 * br, r * 2 / br);
    }
  } else {
    g.noFill(); // Draws an ordinary unfilled ellipse for deeper levels
    strokeHSV(g, h, 0.75, 1, al); // Applies the current recursion-level color
    g.ellipse(x, y, r * 2 * br, r * 2 / br); // Draws the current nested elliptical ring
  }
  // Calculates the radius of each child ring, distance between parent and child ring centers
  let childR = r * p.ratio, offset = r - childR;
  // Creates the specified number of child rings
  for (let i = 0; i < p.kids; i++) {
    // Calculates the angular position of the child ring
    // The rotation changes with time and recursion level
    let a = i * TWO_PI / p.kids + p.rot * (level + 1);
    // Recursively draws the smaller child ring
    drawRings(g, x + cos(a) * offset, y + sin(a) * offset, childR, depth - 1, top, p);
  }
}

// Sample normalized brightness (0..1) from downscaled sense buffer at (x, y)
function brightAt(x, y) {
  // Converts the horizontal / vertical canvas position into a sensing-buffer pixel
  // Modulo wrapping keeps the coordinate within the buffer width / height
  let sx = (floor(x / SENSE_SCALE) + sense.width) % sense.width, sy = (floor(y / SENSE_SCALE) + sense.height) % sense.height;
  // Calculates the starting RGBA pixel index
  // Each pixel occupies four array positions: R, G, B, and A
  let i = 4 * (sy * sense.width + sx), px = sense.pixels; // Gets the pixel array from the sensing buffer
  // Calculates average RGB brightness
  // Dividing by 765 normalizes the result to the range 0–1
  return (px[i] + px[i + 1] + px[i + 2]) / 765;
}

// Render polar interference wave pattern into downscaled field buffer
function drawField() {
  field.loadPixels(); // Loads the current pixel data for direct editing
  let amt = 0.55 * fieldLevel; // Controls the overall brightness of the field
  let L0 = floor(f2); // Gets the integer portion of the angular frequency
  let fr = f2 - L0; // Gets the fractional portion for smooth frequency transitions
  // Calculates horizontal and vertical canvas-to-buffer scaling
  let sx = W / field.width, sy = H / field.height;
  // Iterates through every vertical and horizontal pixel in the field buffer
  for (let y = 0; y < field.height; y++) for (let x = 0; x < field.width; x++) {
    let X = x * sx, Y = y * sy; // Converts buffer X and Y coordinate into canvas coordinates
    // Generates a noise-based distortion value
    let fold = 45 * noise(X * 0.006, Y * 0.006, t * 0.6);
    // Calculates distance from the visual field's center
    // The fold value introduces irregular radial distortion
    let d = dist(X, Y, ctrX, ctrY) + fold;
    // Calculates the radial wave phase
    // Calculates the angle from the field center to this pixel
    let k = d * 0.012 + t * 0.6 + fold * 0.1, ang = atan2(Y - ctrY, X - ctrX);
    // Calculates two angular wave patterns
    // Fractional interpolation allows smooth transitions between frequencies
    let wave2 = (1 - fr) * sin(ang * L0 + k) + fr * sin(ang * (L0 + 1) + k);
    // Combines radial and angular waves to calculate pixel brightness
    let b = pow(map(sin(d * f1 - tunnelPhase) + wave2, -2, 2, 0, 1), 2) * constrain(d / 260, 0.15, 1);
    // Converts the wave value into an interpolated HSV color
    let c = hsvToRgb(lerp(hueA, hueB, (wave2 + 1) / 2), 0.8, b * amt), i = 4 * (y * field.width + x);
    field.pixels[i] = c[0]; field.pixels[i + 1] = c[1]; field.pixels[i + 2] = c[2]; field.pixels[i + 3] = 255;
  }
  field.updatePixels(); // Applies all modified pixel values to the field buffer
}

// Recursively draw swaying border villi branches
function villus(x, y, a, len, depth, hue, sway) {
  if (!depth) return; // Stops recursion when the remaining depth reaches zero
  // Calculates the horizontal and vertical endpoint of the current branch
  let x2 = x + cos(a) * len, y2 = y + sin(a) * len;
  // Sets the branch color using hue and recursion depth
  strokeHSV(null, hue + depth * 12, 0.65, 1, depth * 28 * (0.5 + fieldLevel));
  strokeWeight(depth * 1.1); // Makes deeper branches thicker
  line(x, y, x2, y2); // Draws the current branch segment
  // Creates the first child branch with a positive angular offset
  villus(x2, y2, a + 0.45 + sway, len * 0.7, depth - 1, hue, sway);
  // Creates the second child branch with a negative angular offset
  villus(x2, y2, a - 0.45 + sway, len * 0.7, depth - 1, hue, sway);
}

// Draw top and bottom undulating walls and villi along canvas edges
function drawWalls() {
  noFill(); // Draws outlines without filling enclosed shapes
  for (let side = 0; side < 2; side++) { // Processes both canvas boundaries
    // Determines the vertical direction for each wall
    // Top wall grows downward, bottom wall grows upward
    let dir = side === 0 ? 1 : -1;
    let baseY = side === 0 ? 0 : H; // Selects the appropriate canvas edge    
    strokeHSV(null, hueA, 0.6, 1, 110); // Sets the wall's color and transparency
    strokeWeight(3); // Sets the main wall line thickness
    beginShape(); // Begins drawing the wavy wall outline
    // Moves horizontally across the canvas in 12-pixel intervals
    // Adds a vertex to the wall shape
    for (let x = 0; x <= W; x += 12) vertex(x, baseY + dir * (28 + 14 * sin(x * 0.02 - t * 2.4) * (1 + fieldLevel)));
    endShape(); // Completes the wall outline
    // Generates branching villi at regular horizontal intervals
    for (let x = 0; x <= W; x += 32) {
      // Calculates the current wall height at this position
      let wy = baseY + dir * (28 + 14 * sin(x * 0.02 - t * 2.4) * (1 + fieldLevel));
      // Creates a recursive branching structure extending inward
      villus(x, wy, dir * HALF_PI, 20 + 12 * noise(x * 0.05, side), 3, hueA + side * 40, 0.3 * sin(x * 0.03 - t * 3));
    }
  }
}

// Advance Conway's Game of Life grid by one wrapped generation
function stepGrid() {
  // Creates a new grid with the same dimensions as the original
  // All cells initially contain zero, meaning they are dead
  let next = Array.from({ length: cols }, () => Array(rows).fill(0));
  // Iterates through every horizontal and vertical grid position
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
    let n = 0, h = 0; // Counts the number of living neighboring cells and hue of most recently found living neighbor
    // Checks neighboring horizontal and vertical offsets
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if (dx === 0 && dy === 0) continue; // Skips the current cell because it is not its own neighbor
      // Retrieves the neighboring cell
      // Modulo arithmetic makes the grid wrap around its edges
      let v = grid[(x + dx + cols) % cols][(y + dy + rows) % rows];
      if (v) { n++; h = v; } // Checks whether the neighboring cell is alive
    }
    // Applies Conway's Game of Life survival and birth rules
    next[x][y] = grid[x][y] > 0 ? (n === 2 || n === 3 ? grid[x][y] : 0) : (n === 3 ? h : 0);
  }
  grid = next; // Replaces the original grid with the newly calculated generation
}

// Seed live Game of Life cells with hue around (x, y) within cell radius r
function seedLife(x, y, hue, r = 3) {
  // Converts canvas coordinates into grid coordinates
  let gx = floor(x / CELL), gy = floor(y / CELL);
  // Iterates through horizontal and vertical offsets around the center cell
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
    // Calculates the target horizontal and vertical grid position
    let nx = gx + dx, ny = gy + dy;
    // Checks whether the target cell is inside the grid
    if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && random() < 0.4) 
      // Converts hue into a positive integer between 0 and 359
      // Adds one because zero represents a dead cell
      grid[nx][ny] = floor(((hue % 360) + 360) % 360) + 1;
  }
}

// Draw oscillating live Game of Life cells on the canvas
function drawLife() {
  noStroke(); // Removes cell outlines for a smoother appearance
  // Iterates through every horizontal and vertical grid coordinate
  // Draws only cells containing a nonzero value
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) if (grid[x][y]) {
    // Converts the stored cell value back into its hue
    // Uses partial opacity to create a subtle glowing effect
    fillHSV(null, grid[x][y] - 1, 0.8, 1, 45);
    // Draws the cell as a slightly oscillating ellipse
    ellipse(x * CELL + CELL / 2 + 3 * sin(t * 1.8 + x), y * CELL + CELL / 2 + 3 * cos(t * 1.8 + y), CELL * 0.8, CELL * 0.8);
  }
}

// Convert HSV color (h in degrees, s and v in 0..1) into [r, g, b] in 0..255
function hsvToRgb(h, s = 0.85, v = 1) {
  // Normalizes hue to the range 0–360 and converts it into a 0–6 sector
  h = (((h % 360) + 360) % 360) / 60;
  // Gets the current hue sector, calculates the fractional position, darkest color component
  // Calculates the intermediate color component, alternative intermediate color component
  let i = floor(h), f = h - i, p = v * (1 - s), q = v * (1 - s * f), u = v * (1 - s * (1 - f));
  // Selects RGB values based on the current hue sector
  // red, yellow, green, cyan, blue, magenta, red
  let rgb = [[v, u, p], [q, v, p], [p, v, u], [p, q, v], [u, p, v], [v, p, q]][i % 6];
  // Converts normalized RGB components into the 0–255 range
  return [rgb[0] * 255, rgb[1] * 255, rgb[2] * 255];
}

// Set stroke color from HSV on main canvas (g === null) or graphics buffer g
// Parameters:
// h = hue
// s = saturation
// v = brightness
// a = alpha/transparency
function strokeHSV(g, h, s, v, a) {
  let c = hsvToRgb(h, s, v); // Converts HSV color values into RGB values
  if (g === null)
    // Checks whether drawing should happen on the main canvas
    // Applies the RGB stroke color directly to the main canvas
    stroke(c[0], c[1], c[2], a); 
  else g.stroke(c[0], c[1], c[2], a * INK);
  // Applies the RGB stroke color to the graphics buffer
  // INK controls the final opacity multiplier
}

// Set fill color from HSV on main canvas
function fillHSV(g, h, s, v, a) {
  let c = hsvToRgb(h, s, v);
  if (g === null) fill(c[0], c[1], c[2], a); else g.fill(c[0], c[1], c[2], a * INK);
}

// ============================================================
// 8. CONTROL PANEL
// ============================================================
// Creates an individual toggle button and connects it
// to a parameter stored inside the P configuration object.

let panel;

// Creates the control panel container and toggle buttons below the canvas
function buildUI() {
  panel = createDiv('');
  panel.id('controls');
  panel.style('display', 'flex');
  panel.style('gap', '8px');
  panel.style('margin-top', '10px');

  // Auto Play toggle button
  addToggle('Auto Play', 'auto');
  // Webcam Background toggle button
  addToggle('Webcam Background', 'cambg');
  // Master Sound toggle button
  addToggle('Sound', 'sound');
}

// Creates an individual toggle button connected to parameter `key` in `P`
function addToggle(label, key) {
  let btn = createButton('');
  btn.parent(panel);
  btn.id(key);
  btn.style('background', '#222');
  btn.style('color', '#ddd');
  btn.style('border', '1px solid #555');
  btn.style('padding', '9px 16px');
  btn.style('border-radius', '5px');
  btn.style('cursor', 'pointer');
  btn.style('font-size', '12px');

  uiButtons[key] = btn;
  btn.html(label + (P[key] ? ' ON' : ' OFF'));
  if (P[key]) btn.addClass('on');

  btn.mousePressed(() => toggleParam(key));
}