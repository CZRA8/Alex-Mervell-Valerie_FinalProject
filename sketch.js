
let video; // Webcam video feed
let handPoseModel; // ml5 HandPose model

let art = []; // Brush strokes

let generating = true; // Whether the brush field is actively generating new strokes
let showWebcam = false; // Whether to show the webcam feed in the background

let handPosition = null; // Current hand position in canvas coordinates
let previousHand = null; //	Previous hand position for velocity calculation
let handVelocity; // Current hand velocity vector

let handTrackingAvailable = false; // Whether the hand tracking model is loaded and ready
let palette; // Color palette for brush strokes

// Gesture state
let handGesture = "none"; // Current hand gesture: "none", "open", "fist", or "swipe"
let swipeFrames = 0; // Number of frames remaining in a swipe burst
let lastSwipeTime = 0; // Timestamp of the last detected swipe, used for cooldown management

// Gesture tuning
const SWIPE_THRESHOLD = 12; // minimum speed to trigger a swipe
const SWIPE_DURATION = 8; // number of frames a swipe burst lasts
const SWIPE_COOLDOWN = 180; // time in ms before another swipe can be detected

const FIST_RADIUS = 500; // Radius of influence for fist gesture
const FIST_STRENGTH = 0.65; // Strength of attraction for fist gesture
const REPULSION_RADIUS = 220; // Radius of influence for open hand repulsion

// Brush generation tuning
const INITIAL_BRUSHES = 0; // Initial number of brush strokes to generate
const MAX_BRUSHES = 100; // Maximum number of brush strokes allowed in the field
const GENERATION_INTERVAL = 4; // Number of frames between generating new brush strokes


// =====================================================
// SETUP
// =====================================================

function setup() {
  // Create a full-window canvas
  createCanvas(windowWidth, windowHeight);
  // Set color mode to HSB for more intuitive color manipulation
  colorMode(HSB, 360, 100, 100, 100);
  // Initialize hand velocity vector
  handVelocity = createVector(0, 0);

  // Brush palette
  palette = [
    color(8, 82, 98), // Deep Blue
    color(42, 88, 100), // Vibrant Yellow
    color(210, 80, 95), // Bright Cyan
    color(330, 75, 100), // Vivid Magenta
    color(120, 70, 90), // Lush Green
    color(30, 85, 95), // Warm Orange
    color(200, 60, 90), // Cool Blue
    color(315, 75, 95), // Magenta Purple
    color(178, 72, 92), // Soft Teal
    color(278, 68, 96), // Deep Lavender
    color(330, 75, 100) // Vivid Magenta
  ];

  // Webcam
  video = createCapture(
    VIDEO,
    () => { // Success callback
      console.log("Webcam ready");
    }
  );

  video.size(640, 480); // Set the video size
  video.hide(); // Hide the default video element

  loadML5(); // Load the ml5.js library and initialize hand tracking

  // Initial brush field
  for (let i = 0; i < INITIAL_BRUSHES; i++) {
    // Generate initial brush strokes
    art.push(createBrush());
  }

  background(0); // Dark background for contrast
}


// =====================================================
// LOAD ML5
// =====================================================

function loadML5() {
  if (typeof ml5 !== "undefined") {
    // initialize the hand pose model
    initializeHandPose();
    return;
  }

  const script = document.createElement("script");

  script.src = "https://unpkg.com/ml5@1/dist/ml5.min.js";

  script.onload = () => {
    // ml5.js has been loaded, now we can initialize the hand pose model
    console.log("ml5 loaded");
    initializeHandPose();
  };

  script.onerror = () => {
    // Handle the error if ml5.js fails to load
    console.error("Could not load ml5.js");
  };
  // Append the script to the document head to start loading ml5.js
  document.head.appendChild(script);
}


// =====================================================
// HAND POSE
// =====================================================

async function initializeHandPose() {
  // Check if ml5 and handPose are available
  if (!window.ml5 || !ml5.handPose) {
    // Handle the case where ml5.js or handPose is not available
    console.error("ml5.handPose is unavailable");
    return;
  }
  // Initialize the hand pose model with flipped video for mirror effect
  console.log("Loading HandPose model...");

  handPoseModel = await ml5.handPose(
    {
      flipped: true // Flip the video feed for a mirror effect
    },
    () => { // Model is ready callback
      console.log("HandPose model ready");
      // Start detecting hands in the video feed
      handTrackingAvailable = true;

      handPoseModel.detectStart(
        video, // Start detecting hands in the video feed
        onHandsDetected
      );
    }
  );
}


// =====================================================
// HAND DETECTION
// =====================================================

function onHandsDetected(hands) {
  // Update hand position and gesture based on detected hands
  if (!hands || hands.length === 0) {
    // No hands detected, reset hand state
    handPosition = null;
    previousHand = null;
    handVelocity.mult(0);
    handGesture = "none";
    return;
  }

  // Use the first detected hand for interaction
  const hand = hands[0];
  const points = hand.keypoints || [];

  // If no keypoints are detected, exit early
  if (points.length === 0) {
    return;
  }

  // Find the wrist point, which serves as a reference for hand position
  const wrist =
    points.find(p => p.name === "wrist") ||
    points[0];

  if (!wrist) {
    return;
  }

  // Map webcam coordinates to canvas coordinates
  const current = createVector(
    map(wrist.x, 0, video.width, 0, width),
    map(wrist.y, 0, video.height, 0, height)
  );

  if (previousHand) {
    // Calculate hand movement vector based on previous position
    const movement = p5.Vector.sub(
      current,
      previousHand
    );

    // Smooth movement to avoid sudden jitter
    handVelocity.lerp(movement, 0.5);
  } else { // If this is the first frame with a detected hand, reset velocity
    handVelocity.mult(0); // Reset velocity to zero
  }

  // Update hand position and previous hand position for the next frame
  handPosition = current.copy();
  previousHand = current.copy();

  // ---------------------------------------------
  // GESTURE CLASSIFICATION
  // ---------------------------------------------

  // Check for a fist gesture first, as it takes precedence over other gestures
  const fistDetected = isFist(points);

  if (fistDetected) {
    // If a fist is detected, set the hand gesture to "fist"
    handGesture = "fist";

    // Avoid carrying a previous swipe into a fist
    swipeFrames = 0;

    return;
  }

  // Fast movement triggers a swipe burst
  const currentTime = millis();

  // If the hand is moving fast enough and enough time has passed since the last swipe,
  // trigger a swipe gesture
  if (
    handVelocity.mag() > SWIPE_THRESHOLD &&
    currentTime - lastSwipeTime > SWIPE_COOLDOWN
  ) {
    swipeFrames = SWIPE_DURATION;
    lastSwipeTime = currentTime;
    handGesture = "swipe";
  } else if (swipeFrames > 0) {
    handGesture = "swipe";
  } else {
    handGesture = "open";
  }
}


// =====================================================
// FIST DETECTION
// =====================================================

function isFist(points) {
  // Check if the hand is making a fist based on the positions of keypoints
  const getPoint = name =>
    // Find the keypoint with the specified name
    points.find(p => p.name === name);

  // Get the wrist and middle finger MCP (metacarpophalangeal) joint points
  const wrist = getPoint("wrist");
  const middleMCP = getPoint("middle_finger_mcp");

  if (!wrist || !middleMCP) {
    // If either the wrist or middle finger MCP is missing,
    // we cannot reliably determine if the hand is making a fist
    return false;
  }

  // Use palm size to normalize the measurement
  const handScale = dist(
    wrist.x,
    wrist.y,
    middleMCP.x,
    middleMCP.y
  );

  if (handScale < 1) {
    // If the hand scale is too small, 
    // it may indicate that the hand is not fully detected or is too far away,
    // so we cannot reliably determine if the hand is making a fist
    return false;
  }

  const fingers = [
    // Check the distance between the tip and base of each finger
    ["index_finger_tip", "index_finger_mcp"],
    ["middle_finger_tip", "middle_finger_mcp"],
    ["ring_finger_tip", "ring_finger_mcp"],
    ["pinky_tip", "pinky_mcp"]
  ];

  // Count how many fingers are curled based on the distance between their tips and bases
  let curled = 0;
  let detected = 0;

  for (const [tipName, baseName] of fingers) {
    // Get the tip and base points for the current finger
    const tip = getPoint(tipName);
    const base = getPoint(baseName);

    if (!tip || !base) {
      // If either the tip or base of the finger is missing,
      // we cannot reliably determine if the finger is curled,
      // so we skip this finger and move on to the next one
      continue;
    }
    // Count the finger as detected for fist classification
    detected++;

    // Calculate the distance between the tip and base of the finger
    const tipDistance = dist(
      tip.x,
      tip.y,
      base.x,
      base.y
    );

    // Curled fingers have tips relatively close
    // to their knuckles
    if (tipDistance / handScale < 1.25) {
      curled++;
    }
  }

  // Do not classify a fist if landmarks are missing
  if (detected < 3) {
    return false;
  }

  // A fist is detected if at least 3 fingers are curled
  return curled >= 3;
}


// =====================================================
// DRAW
// =====================================================

function draw() {
  // ---------------------------------------------
  // BACKGROUND
  // ---------------------------------------------

  if (showWebcam) {
    // Show webcam feed with a subtle dark overlay for painterly effect
    push();
    // Flip the webcam feed horizontally for a mirror effect
    translate(width, 0);
    scale(-1, 1);
    // Draw the webcam video feed to fill the canvas
    image(video, 0, 0, width, height);
    // Apply a semi-transparent black overlay to darken the webcam feed
    pop();
    push();
    // Apply a semi-transparent black overlay to darken the webcam feed
    colorMode(RGB, 255);
    // Set no stroke for the overlay rectangle
    noStroke();
    // Fill with black and set alpha for subtle darkening
    fill(0, 0, 0, 70);
    // Draw a rectangle over the entire canvas to darken the webcam feed
    rect(0, 0, width, height);
    // Restore previous drawing state
    pop();
  } else {
    // Subtle fade for persistent painterly trails
    push();
    // Apply a semi-transparent black overlay to create a fading effect for brush strokes
    colorMode(RGB, 255);
    // Set no stroke for the overlay rectangle
    noStroke();
    // Fill with a very dark color and set low alpha for subtle fading
    fill(8, 8, 12, 22);
    // Draw a rectangle over the entire canvas to create a fading effect for brush strokes
    rect(0, 0, width, height);
    // Restore previous drawing state
    pop();
  }


  // ---------------------------------------------
  // GENERATE BRUSHSTROKES
  // ---------------------------------------------

  if (generating) {
    // Generate fewer brushes over time
    if (
      frameCount % GENERATION_INTERVAL === 0 &&
      art.length < MAX_BRUSHES
    ) { // Generate a new brush stroke and add it to the art array
      art.push(createBrush());
    }
  }

  // Count down the swipe burst
  if (swipeFrames > 0) {
    swipeFrames--;
  }


  // ---------------------------------------------
  // UPDATE
  // ---------------------------------------------

  for (const brush of art) {
    // Update each brush stroke's position, velocity,
    // and other properties based on its current state and interactions
    updateBrush(brush);
  }


  // ---------------------------------------------
  // DRAW
  // ---------------------------------------------

  for (const brush of art) {
    // Render each brush stroke to the canvas
    renderBrush(brush);
  }


  // ---------------------------------------------
  // UI
  // ---------------------------------------------
  
  // Render hand position and interaction radius for user feedback
  renderHand();
  renderInstructions();
}


// =====================================================
// CREATE BRUSH
// =====================================================

function createBrush() {
  // Randomize initial properties for a new brush stroke
  const angle = random(TWO_PI);
  const length = random(40, 110);
  const speed = random(0.2, 1.2);

  const direction = p5.Vector.fromAngle(angle);

  const startX =
    width / 2 +
    randomGaussian() * width * 0.27;

  const startY =
    height / 2 +
    randomGaussian() * height * 0.27;

  return {
    // Position
    x: startX,
    y: startY,

    vx: direction.x * speed,
    vy: direction.y * speed,

    // Stroke direction
    angle: angle,

    // Slowly changing direction
    turnSpeed: random(-0.025, 0.025),

    // Length of the stroke
    length: length,

    // Brush width
    width: random(4, 12),

    // Number of bristle lines
    bristles: 3,

    // Color
    hue: random(palette),

    // Transparency
    alpha: random(35, 85),

    // Organic variation
    phase: random(TWO_PI),

    // Life / texture
    age: random(0, 100),

    // Slight scale variation
    scale: random(0.65, 1.35)
  };
}


// =====================================================
// UPDATE BRUSH
// =====================================================

function updateBrush(brush) {
  // ---------------------------------------------
  // ORGANIC MOTION
  // ---------------------------------------------

  if (generating) {
    // Slightly change the brush's angle over time for a more natural, organic motion
    brush.angle += brush.turnSpeed;

    brush.vx += cos(brush.angle) * 0.025;
    brush.vy += sin(brush.angle) * 0.025;

    // Gentle wandering
    brush.vx +=
      sin(frameCount * 0.01 + brush.phase) * 0.01;

    brush.vy +=
      cos(frameCount * 0.013 + brush.phase) * 0.01;
  }


  // ---------------------------------------------
  // HAND INTERACTION
  // ---------------------------------------------

  if (handPosition) {
    // Calculate the distance between the brush and the hand position
    const dx = handPosition.x - brush.x;
    const dy = handPosition.y - brush.y;

    const distance = sqrt(dx * dx + dy * dy);

    // FIST: ATTRACT BRUSHES
    // -------------------------------------------

    if (handGesture === "fist") {
      // Only attract if the brush is within the fist's radius of influence
      if (distance > 1 && distance < FIST_RADIUS) {
        const proximity = 1 - distance / FIST_RADIUS;

        // Gentle attraction for a natural cluster
        const force =
          proximity * proximity * FIST_STRENGTH;

        brush.vx += (dx / distance) * force;
        brush.vy += (dy / distance) * force;
      }
    }

    // OPEN HAND / SWIPE: REPEL BRUSHES
    // -------------------------------------------

    else if (
      // Only repel if the hand is open and not in a fist
      distance > 0 &&
      distance < REPULSION_RADIUS
    ) {
      const nx = -dx / distance;
      const ny = -dy / distance;

      const proximity =
        1 - distance / REPULSION_RADIUS;

      // Original repulsion force
      const force =
        proximity * proximity * 1.8;

      brush.vx += nx * force;
      brush.vy += ny * force;

      // Original swipe interaction + burst
      handleSwipe(brush, proximity);
    }
  }


  // ---------------------------------------------
  // LIMIT SPEED
  // ---------------------------------------------

  const speed = sqrt(
    // Calculate the current speed of the brush based on its velocity components
    brush.vx * brush.vx +
    brush.vy * brush.vy
  );
  // Limit the maximum speed to prevent brushes from moving too fast and becoming uncontrollable
  const maxSpeed = 4.5;

  if (speed > maxSpeed) {
    // Normalize the velocity vector and scale it to the maximum speed
    brush.vx = brush.vx / speed * maxSpeed;
    brush.vy = brush.vy / speed * maxSpeed;
  }


  // ---------------------------------------------
  // MOVE
  // ---------------------------------------------

  // Update the brush's position based on its current velocity
  brush.x += brush.vx;
  brush.y += brush.vy;


  // ---------------------------------------------
  // FRICTION
  // ---------------------------------------------

  // Apply friction to gradually slow down the brush's movement over time for a more natural feel
  brush.vx *= 0.97;
  brush.vy *= 0.97;


  // ---------------------------------------------
  // ROTATE TOWARD MOVEMENT
  // ---------------------------------------------

  const movementAngle = atan2(
    // Calculate the angle of movement based on the brush's velocity components
    brush.vy,
    brush.vx
  );

  brush.angle = lerpAngle(
    // Smoothly interpolate the brush's angle towards the direction of movement for a more natural orientation
    brush.angle,
    movementAngle,
    0.08
  );


  // ---------------------------------------------
  // WRAP AROUND CANVAS
  // ---------------------------------------------

  const margin = brush.length;

  if (brush.x < -margin) {
    // Wrap the brush around to the right side of the canvas if it goes off the left edge
    brush.x = width + margin;
  }

  if (brush.x > width + margin) {
    // Wrap the brush around to the left side of the canvas if it goes off the right edge
    brush.x = -margin;
  }

  if (brush.y < -margin) {
    // Wrap the brush around to the bottom of the canvas if it goes off the top edge
    brush.y = height + margin;
  }

  if (brush.y > height + margin) {
    // Wrap the brush around to the top of the canvas if it goes off the bottom edge
    brush.y = -margin;
  }

  brush.age += 0.5;
}


// =====================================================
// SWIPE FUNCTION
// =====================================================

function handleSwipe(brush, proximity) {
  // Preserve original continuous swipe behavior
  if (handVelocity.mag() > 1) {
    // Apply a stronger force to the brush based on the hand's velocity and proximity to the hand
    const swipeForce = proximity * 0.55;
    
    brush.vx += handVelocity.x * swipeForce;
    brush.vy += handVelocity.y * swipeForce;
  }

  // Additional short directional burst
  if (
    swipeFrames > 0 &&
    handVelocity.mag() > SWIPE_THRESHOLD
  ) { // Apply a burst force to the brush based on the hand's velocity and proximity to the hand
    const burstForce = proximity * 0.12;

    brush.vx += handVelocity.x * burstForce;
    brush.vy += handVelocity.y * burstForce;
  }
}


// =====================================================
// ANGLE INTERPOLATION
// =====================================================

function lerpAngle(a, b, amount) {
  // Interpolate between two angles, taking into account the circular nature of angles
  const difference = atan2(
    sin(b - a),
    cos(b - a)
  );

  return a + difference * amount;
}


// =====================================================
// RENDER BRUSH
// =====================================================

function renderBrush(brush) {
  // begin a new drawing state to isolate transformations and styles for the brush stroke
  push();

  translate(brush.x, brush.y);
  rotate(brush.angle);

  noFill();

  // Main brush body
  stroke(
    brush.hue,
    70,
    100,
    brush.alpha
  );
  
  beginShape();

  for (let i = 0; i <= 30; i++) {
    // Calculate the normalized position along the brush stroke (0 to 1)
    const t = i / 30;

    // Smooth taper
    const taper = sin(t * PI);

    const strokeWidth =
      brush.width * taper;

    // Fluid sideways movement
    const wave =
      sin(
        t * PI * 1.5 +
        brush.phase
      ) *
      brush.width *
      0.25;

    const x = t * brush.length;
    const y = wave;

    vertex(
      x,
      y - strokeWidth / 2
    );
  }

  // Bottom edge, going backwards
  for (let i = 30; i >= 0; i--) {
    const t = i / 30;

    const taper = sin(t * PI);

    const strokeWidth =
      brush.width * taper;

    const wave =
      sin(
        t * PI * 1.5 +
        brush.phase
      ) *
      brush.width *
      0.25;

    const x = t * brush.length;
    const y = wave;

    vertex(
      x,
      y + strokeWidth / 2
    );
  }

  endShape(CLOSE);


  // ---------------------------------------------
  // SUBTLE BRISTLES
  // ---------------------------------------------

  strokeWeight(0.7);

  stroke( // Use a lighter stroke for the bristles to create a subtle effect
    brush.hue,
    50,
    100,
    brush.alpha * 0.18
  );

  for (let i = 0; i < 3; i++) {
    // Slightly offset each bristle line for a more natural, organic look
    const offset =
      map(i, 0, 2, -0.3, 0.3) *
      brush.width;

    beginShape();

    for (let j = 0; j <= 20; j++) {
      const t = j / 20;

      const x = t * brush.length;

      const y =
        offset +
        sin(
          t * PI * 1.5 +
          brush.phase +
          i
        ) *
        brush.width *
        0.12;

      vertex(x, y);
    }

    endShape();
  }

  pop();
}


// =====================================================
// HAND VISUALIZATION
// =====================================================

function renderHand() {
  // Render the hand position and interaction radius for user feedback
  if (!handPosition) {
    return;
  }

  push();

  colorMode(RGB, 255);

  noFill();

  stroke(255, 255, 255, 70);
  strokeWeight(1);

  // Show the interaction radius
  const radius =
    handGesture === "fist"
      ? FIST_RADIUS
      : REPULSION_RADIUS;

  circle(
    handPosition.x,
    handPosition.y,
    radius * 2
  );

  // Hand position marker
  fill(255, 255, 255, 180);
  noStroke();

  circle(
    handPosition.x,
    handPosition.y,
    8
  );

  pop();
}


// =====================================================
// UI
// =====================================================

function renderInstructions() {
  // Render on-screen instructions and status information for the user
  push();

  colorMode(RGB, 255);

  fill(255);
  noStroke();

  textSize(14);
  textAlign(LEFT, TOP);

  text(
    `${generating ? "PAINTING" : "PAUSED"} | SPACE: pause | C: clear | W: webcam ${showWebcam ? "ON" : "OFF"}`,
    18,
    18
  );

  text(
    handTrackingAvailable
      ? "Move or swipe your hand through the brush field"
      : "Loading hand tracking...",
    18,
    40
  );

  // Gesture status
  const gestureLabel = {
    none: "NO HAND",
    open: "OPEN HAND",
    swipe: "SWIPE",
    fist: "FIST - GATHERING"
  };

  text(
    `GESTURE: ${gestureLabel[handGesture] || "NONE"}`,
    18,
    62
  );

  pop();
}


// =====================================================
// KEYBOARD
// =====================================================

function keyPressed() {
  // Toggle brush generation on/off with the spacebar
  if (key === " ") {
    generating = !generating;
    return false;
  }
  // Clear the canvas and reset the brush field with the "C" key
  if (key === "c" || key === "C") {
    art = [];
    return false;
  }
  // Toggle webcam feed display with the "W" key
  if (key === "w" || key === "W") {
    showWebcam = !showWebcam;
    return false;
  }
}


// =====================================================
// RESIZE
// =====================================================

function windowResized() {
  // Adjust the canvas size when the window is resized to maintain full-window coverage
  resizeCanvas(
    windowWidth,
    windowHeight
  );
}
