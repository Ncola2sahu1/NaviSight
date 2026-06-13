/**
 * NAVISIGHT - ACCESSIBLE SPATIAL AMBIENT AUDIO MAP
 * JavaScript Application Logic
 */

// Global Error Catching for Accessibility Debugging
window.onerror = function(message, source, lineno, colno, error) {
  const errDesc = `System Alert: ${message} on line ${lineno}.`;
  console.error(errDesc, error);
  if (typeof announce === 'function') {
    announce(errDesc, true);
  } else {
    alert(errDesc);
  }
  return false;
};

// --- STATE VARIABLES ---
let audioCtx = null;
let soundEnabled = false;
let soundMuted = false;
let sweepActive = true;
let hapticsEnabled = true;

let baseFrequency = 550; // Hz
let speechRate = 1.2;     // Multiplier
let activeBeaconIndex = null;

// Voice Recognition State
let recognition = null;
let isListeningForCommands = false;
let recognitionRunning = false;

// Google Cloud STT Configuration & State
const GOOGLE_API_KEY = "REPLACE_WITH_YOUR_GCP_API_KEY";
let speechEngine = 'google'; // 'native' or 'google'
let mediaRecorder = null;
let audioChunks = [];
let audioStream = null;
let analyser = null;
let javascriptNode = null;
let lastSpeechTime = 0;
let isRecordingLoop = false;

// Canvas & Animation State
const canvas = document.getElementById('sonarCanvas');
const ctx = canvas.getContext('2d');
let currentAngle = 0; // In radians
const sweepSpeed = 0.015; // Radians per frame (approx 1 rad/sec)
let prevAngle = 0;
let animationFrameId = null;

// Sonar Pulse State
let manualPulseActive = false;
let manualPulseRadius = 0;
const maxPulseRadius = 350;

// Guidance State
let currentDestination = '';
let isGuiding = false;

// Audio Beacons State
const beacons = [
  {
    id: 1,
    name: 'Cafe',
    angle: (3 * Math.PI) / 2, // 12 o'clock (straight up)
    distance: 12, // meters
    pulseRadius: 0,
    active: true,
    htmlIndex: 0
  },
  {
    id: 2,
    name: 'Crosswalk',
    angle: 0, // 3 o'clock (straight right)
    distance: 5, // meters
    pulseRadius: 0,
    active: true,
    htmlIndex: 1
  },
  {
    id: 3,
    name: 'Metro Station',
    angle: Math.PI, // 9 o'clock (straight left)
    distance: 28, // meters
    pulseRadius: 0,
    active: true,
    htmlIndex: 2
  }
];

// Interactive Clickable Obstacles (user-added)
let customObstacles = [];

// --- WEBAUDIO SYNTHESIZER ---

function initAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
}

/**
 * Play a spatial audio ping for a specific obstacle
 * @param {number} angle Angle of the obstacle in radians
 * @param {number} distance Distance of the obstacle in meters
 */
function playPing(angle, distance) {
  if (!soundEnabled || soundMuted) return;
  initAudio();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }

  // Calculate frequency based on distance (closer = higher pitch)
  // Range is capped to 50m. Beep frequency spans [baseFrequency, baseFrequency + 450]
  const frequency = baseFrequency + Math.max(0, (50 - distance) * 8);

  // Pan calculated based on Cosine of angle (0 rad -> right (1), PI rad -> left (-1))
  const panVal = Math.max(-1, Math.min(1, Math.cos(angle)));

  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  
  let panner = null;
  if (audioCtx.createStereoPanner) {
    panner = audioCtx.createStereoPanner();
    panner.pan.setValueAtTime(panVal, audioCtx.currentTime);
  }

  // Use a stark sine wave for the sound pulse
  osc.type = 'sine';
  osc.frequency.setValueAtTime(frequency, audioCtx.currentTime);

  // Envelope: Quick attack, fast exponential decay (tactile click)
  gain.gain.setValueAtTime(0, audioCtx.currentTime);
  gain.gain.linearRampToValueAtTime(0.35, audioCtx.currentTime + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.35);

  if (panner) {
    osc.connect(panner);
    panner.connect(gain);
  } else {
    osc.connect(gain);
  }
  gain.connect(audioCtx.destination);

  osc.start(audioCtx.currentTime);
  osc.stop(audioCtx.currentTime + 0.4);

  // Trigger simulated haptic shake if enabled
  if (hapticsEnabled) {
    triggerHapticPulse();
  }
}

/**
 * Synthesize a sweeping chirp sound representing a radar sonar ping
 */
function playPulseSound() {
  if (!soundEnabled || soundMuted) return;
  initAudio();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }

  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(250, audioCtx.currentTime);
  // Sweep frequency upward from 250Hz to 900Hz
  osc.frequency.exponentialRampToValueAtTime(900, audioCtx.currentTime + 0.55);

  gain.gain.setValueAtTime(0, audioCtx.currentTime);
  gain.gain.linearRampToValueAtTime(0.4, audioCtx.currentTime + 0.05);
  gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.6);

  osc.connect(gain);
  gain.connect(audioCtx.destination);

  osc.start(audioCtx.currentTime);
  osc.stop(audioCtx.currentTime + 0.65);
}

// --- ACCESSIBILITY ANNOUNCER ---

/**
 * Speak text verbally using Web Speech API and announce it via ARIA-live
 * @param {string} text Text to read aloud
 * @param {boolean} assertive Set true to speak immediately and interrupt other voices
 */
function announce(text, assertive = false) {
  // Update screen-reader live regions
  const liveRegion = document.getElementById(assertive ? 'sr-alerts' : 'sr-announcements');
  if (liveRegion) {
    liveRegion.textContent = '';
    // Tiny delay to ensure screen readers register the text change
    setTimeout(() => {
      liveRegion.textContent = text;
    }, 50);
  }

  // Web Speech API
  if ('speechSynthesis' in window) {
    if (assertive) {
      window.speechSynthesis.cancel();
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = speechRate;
    utterance.volume = 1.0;
    
    // Choose a high-contrast voice if available
    window.speechSynthesis.speak(utterance);
  }
}

/**
 * Trigger visual vibration representation of a haptic buzz
 */
function triggerHapticPulse() {
  if (!hapticsEnabled) return;
  
  // Real device vibration if supported
  if ('vibrate' in navigator) {
    navigator.vibrate(50);
  }

  // Desktop visual haptics: shaking the body or dashboard
  const appGrid = document.getElementById('main-content');
  if (appGrid) {
    appGrid.classList.add('haptic-shake');
    setTimeout(() => {
      appGrid.classList.remove('haptic-shake');
    }, 150);
  }
}

// --- HELPER FUNCTIONS ---

/**
 * Check if a target angle falls within a swept angle segment (handles 0/2PI wrapping)
 */
function angleBetween(target, start, end) {
  const PI2 = Math.PI * 2;
  const t = (target % PI2 + PI2) % PI2;
  const s = (start % PI2 + PI2) % PI2;
  const e = (end % PI2 + PI2) % PI2;
  
  if (s <= e) {
    return t >= s && t <= e;
  } else {
    // Overlaps the wrapping boundary
    return t >= s || t <= e;
  }
}

/**
 * Convert radian angle relative to center to a 12-hour clock direction
 */
function radianToClock(rad) {
  let angle = rad;
  if (angle < 0) angle += Math.PI * 2;
  
  // 3 o'clock is 0 rad
  // Map angle [0, 2PI] to [3, 15] clock hours
  let hour = 3 + (angle / (Math.PI * 2)) * 12;
  hour = Math.round(hour);
  if (hour > 12) hour -= 12;
  if (hour <= 0) hour += 12;
  return hour;
}

// --- CANVAS MAP DRAWING LOOP ---

/**
 * Helper to draw a Google Maps style location pin
 */
function drawPin(x, y, label, color, isSelected) {
  ctx.save();
  
  // Drop shadow
  ctx.beginPath();
  ctx.ellipse(x, y + 2, 8, 3, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.15)';
  ctx.fill();

  const scaleSize = isSelected ? 1.25 : 1.0;

  // Teardrop path
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(x - 10 * scaleSize, y - 16 * scaleSize, x - 12 * scaleSize, y - 24 * scaleSize, x, y - 30 * scaleSize);
  ctx.bezierCurveTo(x + 12 * scaleSize, y - 24 * scaleSize, x + 10 * scaleSize, y - 16 * scaleSize, x, y);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  // White inner circle
  ctx.beginPath();
  ctx.arc(x, y - 20 * scaleSize, 4 * scaleSize, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Label text on top of the pin
  ctx.fillStyle = '#202124';
  ctx.font = 'bold 11px "Outfit"';
  ctx.textAlign = 'center';
  ctx.fillText(label.toUpperCase(), x, y - 35 * scaleSize);

  ctx.restore();
}

function drawSonar() {
  const width = canvas.width;
  const height = canvas.height;
  const cx = width / 2;
  const cy = height / 2;
  const scale = 8; // 8px per meter

  // 1. Draw Map Background (Google Maps Off-White land color)
  ctx.fillStyle = '#f4f3f0';
  ctx.fillRect(0, 0, width, height);

  // 2. Draw Parks (Google green area)
  ctx.fillStyle = '#d2eed4';
  // Central Park block in top-left
  ctx.fillRect(20, 20, 200, 150);
  
  ctx.fillStyle = '#34a853';
  ctx.font = 'bold 11px "Outfit"';
  ctx.textAlign = 'left';
  ctx.fillText("CENTRAL PARK", 35, 45);

  // 3. Draw Water Bodies (Google blue area)
  ctx.fillStyle = '#aad3df';
  ctx.beginPath();
  ctx.moveTo(420, 500);
  ctx.bezierCurveTo(460, 420, 520, 380, 600, 340);
  ctx.lineTo(600, 500);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#1a73e8';
  ctx.font = 'italic bold 11px "Outfit"';
  ctx.fillText("EAST RIVER", 500, 450);

  // 4. Draw Intersecting Roads (Google Maps style white roads with gray borders)
  // Main Street (Horizontal)
  ctx.fillStyle = '#dad8c5'; // Road casing
  ctx.fillRect(0, cy - 22, width, 44);
  ctx.fillStyle = '#ffffff'; // Road surface
  ctx.fillRect(0, cy - 20, width, 40);

  // North Avenue (Vertical)
  ctx.fillStyle = '#dad8c5'; // Road casing
  ctx.fillRect(cx - 22, 0, 44, height);
  ctx.fillStyle = '#ffffff'; // Road surface
  ctx.fillRect(cx - 20, 0, 40, height);

  // Clear Road Intersection
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(cx - 20, cy - 20, 40, 40);

  // Road Names
  ctx.fillStyle = '#70757a';
  ctx.font = '700 10px "Outfit"';
  ctx.textAlign = 'center';
  ctx.fillText("MAIN STREET", 120, cy + 4);
  ctx.fillText("MAIN STREET", 480, cy + 4);

  ctx.save();
  ctx.translate(cx + 4, 80);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("NORTH AVENUE", 0, 0);
  ctx.restore();

  ctx.save();
  ctx.translate(cx + 4, 420);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("NORTH AVENUE", 0, 0);
  ctx.restore();

  // 5. Update Beacon Positions and Collisions
  beacons.forEach(beacon => {
    // Calculate visual canvas coordinate
    const bx = cx + Math.cos(beacon.angle) * (beacon.distance * scale);
    const by = cy + Math.sin(beacon.angle) * (beacon.distance * scale);
    beacon.x = bx;
    beacon.y = by;

    // Expanding Ping Ring if active
    if (beacon.pulseRadius > 0) {
      ctx.beginPath();
      ctx.arc(bx, by, beacon.pulseRadius, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(26, 115, 232, 0.4)';
      ctx.lineWidth = 2;
      ctx.stroke();

      beacon.pulseRadius += 2;
      if (beacon.pulseRadius > 35) {
        beacon.pulseRadius = 0;
      }
    }
  });

  // Update Custom User-Added Obstacles
  customObstacles.forEach(obs => {
    if (obs.pulseRadius > 0) {
      ctx.beginPath();
      ctx.arc(obs.x, obs.y, obs.pulseRadius, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(251, 188, 5, 0.4)';
      ctx.lineWidth = 2;
      ctx.stroke();

      obs.pulseRadius += 2;
      if (obs.pulseRadius > 30) {
        obs.pulseRadius = 0;
      }
    }
  });

  // 6. Draw Route Guidance Line (Dashed pulsing path along the road grid)
  let routeTarget = null;
  if (activeBeaconIndex !== null) {
    routeTarget = beacons[activeBeaconIndex];
  } else if (isGuiding) {
    // Try to match search query to a beacon
    const destLower = currentDestination.toLowerCase();
    if (destLower.includes("cafe")) {
      routeTarget = beacons[0];
    } else if (destLower.includes("cross") || destLower.includes("walk")) {
      routeTarget = beacons[1];
    } else if (destLower.includes("metro") || destLower.includes("station")) {
      routeTarget = beacons[2];
    } else {
      routeTarget = beacons[0];
    }
  }

  if (routeTarget) {
    const tx = routeTarget.x;
    const ty = routeTarget.y;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    // Grid routing path
    ctx.lineTo(cx, ty);
    ctx.lineTo(tx, ty);

    // Casing
    ctx.strokeStyle = 'rgba(21, 87, 176, 0.6)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Route Blue Line
    ctx.strokeStyle = '#4285f4';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Pulse dots along the route
    const dashOffset = (Date.now() / 40) % 24;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 20]);
    ctx.lineDashOffset = -dashOffset;
    ctx.stroke();

    ctx.restore();
  }

  // 7. Draw Beacon and Obstacle Teardrop Pins
  beacons.forEach((beacon, idx) => {
    const isSelected = (activeBeaconIndex === idx);
    const pinColor = (idx === 0) ? '#ea4335' : (idx === 1) ? '#34a853' : '#1a73e8';
    drawPin(beacon.x, beacon.y, beacon.name, pinColor, isSelected);
  });

  customObstacles.forEach((obs, index) => {
    drawPin(obs.x, obs.y, `OBJ ${index + 1}`, '#fbbc05', false);
  });

  // 8. Update Radar/Lidar Scan Rotation & Check Collision
  if (sweepActive) {
    prevAngle = currentAngle;
    currentAngle += sweepSpeed;
    if (currentAngle >= Math.PI * 2) {
      currentAngle -= Math.PI * 2;
    }
  }

  // Draw translucent GPS Cone Scanner overlay
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  // draw 40 degree sweeping sector
  ctx.arc(cx, cy, 350, currentAngle - 0.35, currentAngle + 0.05);
  ctx.closePath();
  
  // Radial gradient for fading Lidar scan cone
  const radGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 350);
  radGrad.addColorStop(0, 'rgba(26, 115, 232, 0.18)');
  radGrad.addColorStop(0.5, 'rgba(26, 115, 232, 0.08)');
  radGrad.addColorStop(1, 'rgba(26, 115, 232, 0)');
  ctx.fillStyle = radGrad;
  ctx.fill();

  // Edge guide line
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  const sx = cx + Math.cos(currentAngle) * 350;
  const sy = cy + Math.sin(currentAngle) * 350;
  ctx.lineTo(sx, sy);
  ctx.strokeStyle = 'rgba(26, 115, 232, 0.4)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Check sweep collisions
  if (sweepActive) {
    beacons.forEach(beacon => {
      if (angleBetween(beacon.angle, prevAngle, currentAngle)) {
        beacon.pulseRadius = 8;
        playPing(beacon.angle, beacon.distance);
      }
    });

    customObstacles.forEach(obs => {
      if (obs.angle !== undefined && angleBetween(obs.angle, prevAngle, currentAngle)) {
        obs.pulseRadius = 6;
        playPing(obs.angle, obs.distance);
      }
    });
  }

  // 9. Draw Manual GPS Search Ripple Wave
  if (manualPulseActive) {
    ctx.beginPath();
    ctx.arc(cx, cy, manualPulseRadius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(26, 115, 232, 0.6)';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, manualPulseRadius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(26, 115, 232, 0.03)';
    ctx.fill();

    const currentPulseDist = manualPulseRadius / scale;
    const prevPulseDist = (manualPulseRadius - 8) / scale;

    beacons.forEach(beacon => {
      if (beacon.distance >= prevPulseDist && beacon.distance <= currentPulseDist) {
        beacon.pulseRadius = 8;
        playPing(beacon.angle, beacon.distance);
      }
    });

    customObstacles.forEach(obs => {
      if (obs.distance >= prevPulseDist && obs.distance <= currentPulseDist) {
        obs.pulseRadius = 6;
        playPing(obs.angle, obs.distance);
      }
    });

    manualPulseRadius += 6;
    if (manualPulseRadius > maxPulseRadius) {
      manualPulseActive = false;
      manualPulseRadius = 0;
    }
  }

  // 10. Draw Pulsing Blue GPS User Dot (Classic Google Maps style)
  const pulseFactor = (Date.now() % 1500) / 1500;
  const haloRadius = 10 + pulseFactor * 25;
  const haloAlpha = 0.3 * (1 - pulseFactor);
  ctx.beginPath();
  ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(26, 115, 232, ${haloAlpha})`;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#dadce0';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 6, 0, Math.PI * 2);
  ctx.fillStyle = '#1a73e8';
  ctx.fill();

  animationFrameId = requestAnimationFrame(drawSonar);
}

// --- INTERACTIVE EVENTS & HANDLERS ---

/**
 * Handle clicking on the canvas: adds custom obstacle, pings it, and announces it
 */
function handleCanvasClick(e) {
  const rect = canvas.getBoundingClientRect();
  const clickX = e.clientX - rect.left;
  const clickY = e.clientY - rect.top;

  const cx = canvas.width / 2;
  const cy = canvas.height / 2;

  // Calculate coordinates relative to center
  const dx = clickX - cx;
  const dy = clickY - cy;

  // Calculate real distance and angle
  const scale = 8;
  const distance = Math.round((Math.sqrt(dx * dx + dy * dy) / scale) * 10) / 10;
  
  if (distance > 50) {
    announce("Clicked location out of range (greater than 50 meters).", true);
    return;
  }

  const angle = Math.atan2(dy, dx);
  const clockDirection = radianToClock(angle);

  // Add custom obstacle
  const newObs = {
    x: clickX,
    y: clickY,
    angle: angle,
    distance: distance,
    pulseRadius: 8
  };
  
  customObstacles.push(newObs);
  if (customObstacles.length > 5) {
    customObstacles.shift(); // keep maximum of 5 custom obstacles
  }

  // Highlight canvas visually
  canvas.classList.add('flash-active');
  setTimeout(() => canvas.classList.remove('flash-active'), 300);

  // Sound and announce
  playPing(angle, distance);
  announce(`Obstacle detected: ${distance} meters, at ${clockDirection} o'clock.`, true);
}

/**
 * Trigger manual radar sweep wave
 */
function triggerManualPulse() {
  if (manualPulseActive) return;
  manualPulseActive = true;
  manualPulseRadius = 10;
  
  playPulseSound();
  
  // Highlight sonar container border
  const sonarSection = document.querySelector('.sonar-section');
  if (sonarSection) {
    sonarSection.classList.add('flash-active');
    setTimeout(() => sonarSection.classList.remove('flash-active'), 300);
  }

  announce("Triggering high frequency sonar sweep pulse.", true);
}

/**
 * Toggle sweep scanning activity
 */
function toggleSweep(forceState = null) {
  const badge = document.getElementById('sweep-status-badge');
  
  if (forceState !== null) {
    sweepActive = forceState;
  } else {
    sweepActive = !sweepActive;
  }

  if (sweepActive) {
    if (badge) {
      badge.textContent = "SWEEP ACTIVE";
      badge.style.borderStyle = "solid";
    }
    announce("Sonar scanning sweep resumed.");
  } else {
    if (badge) {
      badge.textContent = "SWEEP PAUSED";
      badge.style.borderStyle = "dashed";
    }
    announce("Sonar scanning sweep paused.");
  }
}

/**
 * Toggle sound engine
 */
function toggleSound() {
  soundEnabled = !soundEnabled;
  const toggleSoundBtn = document.getElementById('toggleSoundBtn');
  const indicator = toggleSoundBtn.querySelector('.btn-indicator');

  if (soundEnabled) {
    initAudio();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    toggleSoundBtn.setAttribute('aria-pressed', 'true');
    toggleSoundBtn.classList.remove('btn-primary');
    toggleSoundBtn.classList.add('btn-secondary');
    if (indicator) indicator.textContent = "[ ON ]";
    announce("Ambient Audio spatializer engine activated.", true);
  } else {
    toggleSoundBtn.setAttribute('aria-pressed', 'false');
    toggleSoundBtn.classList.remove('btn-secondary');
    toggleSoundBtn.classList.add('btn-primary');
    if (indicator) indicator.textContent = "[ OFF ]";
    announce("Ambient Audio spatializer engine deactivated.", true);
  }
}

/**
 * Select a specific beacon from the list and lock audio sweep onto it
 */
function selectBeacon(beaconElement, index) {
  // Deselect previous
  document.querySelectorAll('.beacon-item').forEach(btn => {
    btn.classList.remove('selected-beacon');
    btn.setAttribute('aria-selected', 'false');
  });

  // Highlight selected
  beaconElement.classList.add('selected-beacon');
  beaconElement.setAttribute('aria-selected', 'true');

  activeBeaconIndex = index;
  const beacon = beacons[index];
  
  // Snap the sonar sweep line close to beacon angle for immediate ping
  currentAngle = beacon.angle - 0.15;
  beacon.pulseRadius = 10;
  
  // Play sound
  playPing(beacon.angle, beacon.distance);
  
  // Announce lock
  const clockDirection = radianToClock(beacon.angle);
  announce(`Spatial audio locked on ${beacon.name}: ${beacon.distance} meters, at ${clockDirection} o'clock.`, true);
}

/**
 * Start simulated guidance route to input destination
 */
function startGuidance() {
  const destInput = document.getElementById('destInput');
  const dest = destInput.value.trim();

  if (!dest) {
    announce("Error: Destination field is empty. Please input a destination location.", true);
    destInput.focus();
    return;
  }

  currentDestination = dest;
  isGuiding = true;

  // Set matching beacon as active
  const destLower = dest.toLowerCase();
  if (destLower.includes("cafe")) {
    activeBeaconIndex = 0;
  } else if (destLower.includes("cross") || destLower.includes("walk")) {
    activeBeaconIndex = 1;
  } else if (destLower.includes("metro") || destLower.includes("station")) {
    activeBeaconIndex = 2;
  } else {
    activeBeaconIndex = null;
  }
  
  const guidanceBtn = document.getElementById('guidanceBtn');
  guidanceBtn.textContent = "GUIDANCE RUNNING";
  guidanceBtn.classList.remove('btn-primary');
  guidanceBtn.classList.add('btn-secondary');

  announce(`Initiating routing instructions to ${currentDestination}. Ambient sonar active. Nearest beacon is Cafe at twelve o'clock, twelve meters.`, true);
}

/**
 * Handle adjustment of control panels
 */
function adjustControl(type, direction) {
  if (type === 'frequency') {
    if (direction === 'inc') {
      baseFrequency = Math.min(1200, baseFrequency + 50);
    } else {
      baseFrequency = Math.max(200, baseFrequency - 50);
    }
    document.getElementById('freqVal').textContent = `${baseFrequency} Hz`;
    announce(`Audio frequency set to ${baseFrequency} Hertz.`);
  } else if (type === 'speech') {
    if (direction === 'inc') {
      speechRate = Math.min(2.5, speechRate + 0.1);
    } else {
      speechRate = Math.max(0.5, speechRate - 0.1);
    }
    // Fix rounding errors e.g. 1.2000000000000002
    speechRate = Math.round(speechRate * 10) / 10;
    document.getElementById('speechVal').textContent = `${speechRate}x`;
    announce(`Speech delivery rate set to ${speechRate} times standard.`);
  }
}

/**
 * Toggle visual/vibrational haptics
 */
function toggleHaptics() {
  hapticsEnabled = !hapticsEnabled;
  const btn = document.getElementById('hapticToggleBtn');
  
  if (hapticsEnabled) {
    btn.textContent = "HAPTICS: ENABLED";
    btn.setAttribute('aria-pressed', 'true');
    btn.classList.remove('active');
    triggerHapticPulse();
    announce("Tactile haptic sync active.");
  } else {
    btn.textContent = "HAPTICS: DISABLED";
    btn.setAttribute('aria-pressed', 'false');
    btn.classList.add('active');
    announce("Tactile haptic sync suspended.");
  }
}

/**
 * Clear custom obstacles and input state
 */
function resetMap() {
  customObstacles = [];
  document.getElementById('destInput').value = '';
  isGuiding = false;
  activeBeaconIndex = null;
  
  const guidanceBtn = document.getElementById('guidanceBtn');
  guidanceBtn.textContent = "START AUDIO GUIDANCE";
  guidanceBtn.classList.remove('btn-secondary');
  guidanceBtn.classList.add('btn-primary');

  document.querySelectorAll('.beacon-item').forEach(btn => {
    btn.classList.remove('selected-beacon');
    btn.setAttribute('aria-selected', 'false');
  });

  announce("NaviSight dashboard reset. All custom obstacles cleared.", true);
}

// --- KEYBOARD SHORTCUT ENGINE ---

function handleKeyboardShortcuts(e) {
  // If focused element is input field, ignore single key shortcuts except Escape
  const activeEl = document.activeElement;
  const isInput = activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA';

  if (isInput) {
    if (e.key === 'Escape') {
      e.preventDefault();
      document.getElementById('destInput').value = '';
      announce("Destination cleared.", true);
      document.getElementById('destInput').focus();
    }
    return;
  }

  // Keybindings
  switch (e.key.toLowerCase()) {
    case ' ': // Spacebar
      e.preventDefault();
      toggleSweep();
      break;

    case 'm': // Mute sound
      e.preventDefault();
      soundMuted = !soundMuted;
      announce(soundMuted ? "Audio feedback muted." : "Audio feedback active.", true);
      break;

    case 'p': // Manual pulse
      e.preventDefault();
      triggerManualPulse();
      break;

    case 'g': // Focus navigation text field
      e.preventDefault();
      document.getElementById('destInput').focus();
      announce("Destination input field focused. Press Escape to clear.");
      break;

    case 'v': // Toggle Voice Commands Listening
      e.preventDefault();
      toggleVoiceListening();
      break;

    case '1': // Focus Cafe Beacon
      e.preventDefault();
      const b1 = document.querySelectorAll('.beacon-item')[0];
      if (b1) {
        b1.focus();
        selectBeacon(b1, 0);
      }
      break;

    case '2': // Focus Crosswalk Beacon
      e.preventDefault();
      const b2 = document.querySelectorAll('.beacon-item')[1];
      if (b2) {
        b2.focus();
        selectBeacon(b2, 1);
      }
      break;

    case '3': // Focus Metro Station Beacon
      e.preventDefault();
      const b3 = document.querySelectorAll('.beacon-item')[2];
      if (b3) {
        b3.focus();
        selectBeacon(b3, 2);
      }
      break;

    case 'escape':
      e.preventDefault();
      resetMap();
      break;
  }
}

/**
 * Handle arrow keys specifically on Canvas focus for manual navigation scanning pings
 */
function handleCanvasArrows(e) {
  if (document.activeElement !== canvas) return;

  let angle = null;
  let directionName = '';

  switch (e.key) {
    case 'ArrowUp':
      e.preventDefault();
      angle = (3 * Math.PI) / 2; // 12 o'clock
      directionName = "12 o'clock (Ahead)";
      break;
    case 'ArrowRight':
      e.preventDefault();
      angle = 0; // 3 o'clock
      directionName = "3 o'clock (Right)";
      break;
    case 'ArrowDown':
      e.preventDefault();
      angle = Math.PI / 2; // 6 o'clock
      directionName = "6 o'clock (Behind)";
      break;
    case 'ArrowLeft':
      e.preventDefault();
      angle = Math.PI; // 9 o'clock
      directionName = "9 o'clock (Left)";
      break;
  }

  if (angle !== null) {
    // Highlight canvas
    canvas.classList.add('flash-active');
    setTimeout(() => canvas.classList.remove('flash-active'), 200);

    // Trigger directional sweep manually
    currentAngle = angle;
    
    // Play manual directional feedback beep at a close nominal range (8m)
    playPing(angle, 8);
    announce(`Manual sweep scan ping focused at ${directionName}.`, true);
  }
}

// --- VOICE COMMAND ENGINE ---

/**
 * Initialize Web Speech Recognition API with try-catch safety
 */
function initSpeechRecognition() {
  try {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.warn("Speech Recognition API not supported in this browser.");
      return false;
    }
    
    recognition = new SpeechRecognition();
    recognition.continuous = false; // continuous=false is MUCH more stable in browsers
    recognition.interimResults = false;
    recognition.lang = 'en-US';
    
    recognition.onstart = () => {
      isListeningForCommands = true;
      recognitionRunning = true;
      updateVoiceUI();
    };
    
    recognition.onresult = (event) => {
      try {
        const last = event.results.length - 1;
        const transcript = event.results[last][0].transcript.trim().toLowerCase();
        console.log("Voice Command Received: ", transcript);
        handleVoiceCommand(transcript);
      } catch (e) {
        console.error("Error in onresult handler:", e);
      }
    };
    
    recognition.onerror = (event) => {
      console.error("Speech Recognition Error: ", event.error);
      if (event.error === 'not-allowed') {
        announce("Microphone access denied. Please allow microphone access to use voice commands.", true);
        stopVoiceListening();
      } else if (event.error === 'no-speech') {
        console.warn("Speech recognition timed out: no speech detected.");
      } else {
        console.error("Speech error code:", event.error);
      }
    };
    
    recognition.onend = () => {
      recognitionRunning = false;
      // Auto-restart if voice listening was not explicitly disabled by user
      if (isListeningForCommands) {
        setTimeout(() => {
          if (isListeningForCommands && !recognitionRunning) {
            try {
              recognition.start();
            } catch (e) {
              console.error("Failed to restart speech recognition:", e);
            }
          }
        }, 300); // 300ms buffer to allow Chrome to clean up previous session
      } else {
        updateVoiceUI();
      }
    };
    
    return true;
  } catch (err) {
    console.error("Error creating SpeechRecognition instance:", err);
    return false;
  }
}

// --- GOOGLE CLOUD SPEECH ENGINE FALLBACK ---

/**
 * Start recording mic and monitor silence to send audio to Google Cloud Speech API
 */
function startGoogleSpeechLoop() {
  if (isRecordingLoop) return;
  
  navigator.mediaDevices.getUserMedia({ audio: true })
    .then(stream => {
      audioStream = stream;
      
      // Setup Web Audio nodes for level/silence analysis
      const source = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      
      javascriptNode = audioCtx.createScriptProcessor(2048, 1, 1);
      
      source.connect(analyser);
      analyser.connect(javascriptNode);
      javascriptNode.connect(audioCtx.destination);
      
      mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      audioChunks = [];
      
      mediaRecorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) {
          audioChunks.push(e.data);
        }
      };
      
      mediaRecorder.onstop = () => {
        if (audioChunks.length === 0) return;
        
        const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.readAsDataURL(audioBlob);
        reader.onloadend = () => {
          const base64Data = reader.result.split(',')[1];
          if (base64Data && isListeningForCommands) {
            sendToGoogleSpeechAPI(base64Data);
          }
        };
      };
      
      isRecordingLoop = true;
      mediaRecorder.start();
      lastSpeechTime = Date.now();
      
      const voiceStatus = document.getElementById('voiceStatusText');
      if (voiceStatus) voiceStatus.textContent = "LISTENING (GC)";
      
      announce("Google Cloud voice command mode activated. Speak now. Say 'what can you do' to hear commands.", true);
      
      // Silence detection loop
      javascriptNode.onaudioprocess = () => {
        if (!isListeningForCommands) return;
        
        const array = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(array);
        
        let sum = 0;
        for (let i = 0; i < array.length; i++) {
          sum += array[i];
        }
        const averageVolume = sum / array.length;
        
        const voiceStatus = document.getElementById('voiceStatusText');
        
        // Threshold: 15-20 is speech level
        if (averageVolume > 18) {
          lastSpeechTime = Date.now();
          if (voiceStatus && voiceStatus.textContent !== "SPEAKING...") {
            voiceStatus.textContent = "SPEAKING...";
          }
        } else {
          // If quiet for more than 1.5 seconds, process spoken chunk
          if (Date.now() - lastSpeechTime > 1500 && isRecordingLoop) {
            try {
              mediaRecorder.stop();
              isRecordingLoop = false;
              if (voiceStatus) voiceStatus.textContent = "PROCESSING...";
              
              // Restart next recording chunk after a short pause
              setTimeout(() => {
                if (isListeningForCommands && !isRecordingLoop) {
                  audioChunks = [];
                  mediaRecorder.start();
                  isRecordingLoop = true;
                  lastSpeechTime = Date.now();
                  if (voiceStatus) voiceStatus.textContent = "LISTENING (GC)";
                }
              }, 150);
            } catch (err) {
              console.error("Error in recording loop recycle:", err);
            }
          }
        }
      };
    })
    .catch(err => {
      console.error("Microphone access failed for Google Cloud engine:", err);
      announce("Microphone access denied. Google Cloud STT de-activated.", true);
      stopVoiceListening();
    });
}

/**
 * Disconnect Web Audio nodes and stop mic stream
 */
function stopGoogleSpeechLoop() {
  isRecordingLoop = false;
  
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    try {
      mediaRecorder.stop();
    } catch (e) {
      // Ignore
    }
  }
  
  if (audioStream) {
    audioStream.getTracks().forEach(track => track.stop());
    audioStream = null;
  }
  
  if (javascriptNode) {
    try {
      javascriptNode.disconnect();
    } catch (e) {}
    javascriptNode = null;
  }
  
  if (analyser) {
    try {
      analyser.disconnect();
    } catch (e) {}
    analyser = null;
  }
  
  const voiceStatus = document.getElementById('voiceStatusText');
  if (voiceStatus) voiceStatus.textContent = "STANDBY";
  
  announce("Google Cloud voice command mode deactivated.", true);
}

/**
 * Send raw base64 WebM audio to Google Cloud Speech API
 */
function sendToGoogleSpeechAPI(base64Audio) {
  const url = `https://speech.googleapis.com/v1/speech:recognize?key=${GOOGLE_API_KEY}`;
  
  const requestBody = {
    config: {
      encoding: "WEBM_OPUS",
      sampleRateHertz: 48000,
      languageCode: "en-US"
    },
    audio: {
      content: base64Audio
    }
  };

  fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(requestBody)
  })
  .then(response => {
    if (!response.ok) {
      throw new Error(`Google API Http Error: ${response.status}`);
    }
    return response.json();
  })
  .then(data => {
    if (data.results && data.results[0] && data.results[0].alternatives && data.results[0].alternatives[0]) {
      const transcript = data.results[0].alternatives[0].transcript.trim();
      console.log("Google Cloud Speech recognized: ", transcript);
      
      // Update UI transcript
      const transcriptText = document.getElementById('voiceTranscriptText');
      if (transcriptText) {
        transcriptText.textContent = `"${transcript.toUpperCase()}"`;
      }
      
      // Execute command
      handleVoiceCommand(transcript.toLowerCase());
    } else {
      console.warn("Google Cloud Speech did not return any transcription result.");
    }
  })
  .catch(err => {
    console.error("Google Cloud Speech recognize API failed:", err);
    // Display error in transcript
    const transcriptText = document.getElementById('voiceTranscriptText');
    if (transcriptText) {
      transcriptText.textContent = `"ERROR: API KEY MIGHT BE INVALID"`;
    }
  });
}

/**
 * Toggle the selected speech recognition engine
 */
function toggleSpeechEngine() {
  const wasListening = isListeningForCommands;
  
  if (wasListening) {
    stopVoiceListening();
  }
  
  const engineBtn = document.getElementById('engineToggleBtn');
  
  if (speechEngine === 'google') {
    speechEngine = 'native';
    if (engineBtn) {
      engineBtn.textContent = "ENGINE: BROWSER NATIVE";
      engineBtn.setAttribute('aria-pressed', 'false');
      engineBtn.classList.add('active');
    }
    announce("Speech engine set to Native Browser.");
  } else {
    speechEngine = 'google';
    if (engineBtn) {
      engineBtn.textContent = "ENGINE: GOOGLE CLOUD";
      engineBtn.setAttribute('aria-pressed', 'true');
      engineBtn.classList.remove('active');
    }
    announce("Speech engine set to Google Cloud Speech API.");
  }
  
  // Auto-resume if it was active
  if (wasListening) {
    setTimeout(() => {
      startVoiceListening();
    }, 400);
  }
}

/**
 * Toggle voice commands listener
 */
function toggleVoiceListening() {
  try {
    initAudio();
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume();
    }

    if (isListeningForCommands) {
      stopVoiceListening();
    } else {
      startVoiceListening();
    }
  } catch (e) {
    console.error("Error in toggleVoiceListening:", e);
    announce(`Error toggling voice control: ${e.message}`, true);
  }
}

/**
 * Start listening for voice inputs
 */
function startVoiceListening() {
  try {
    isListeningForCommands = true;
    updateVoiceUI();
    
    if (speechEngine === 'google') {
      startGoogleSpeechLoop();
    } else {
      // Native STT Engine
      if (!recognition) {
        const supported = initSpeechRecognition();
        if (!supported) {
          announce("Voice recognition is not supported in this browser. Please use Google Chrome or Microsoft Edge.", true);
          isListeningForCommands = false;
          updateVoiceUI();
          return;
        }
      }
      if (!recognitionRunning) {
        recognition.start();
        announce("Voice command mode activated. Speak now. Say 'what can you do' to hear all valid commands.", true);
      } else {
        announce("Voice commands already active.", true);
      }
    }
  } catch (e) {
    console.error("Failed to start voice listening:", e);
    announce(`Speech engine error: ${e.message}`, true);
    isListeningForCommands = false;
    updateVoiceUI();
  }
}

/**
 * Stop listening for voice inputs
 */
function stopVoiceListening() {
  try {
    isListeningForCommands = false;
    updateVoiceUI();
    
    if (speechEngine === 'google') {
      stopGoogleSpeechLoop();
    } else {
      if (recognition) {
        recognition.stop();
      }
      announce("Voice command mode deactivated.", true);
    }
  } catch (e) {
    console.error("Failed to stop voice listening:", e);
  }
}

/**
 * Update the UI state of the voice button
 */
function updateVoiceUI() {
  const btn = document.getElementById('voiceListenBtn');
  if (btn) {
    if (isListeningForCommands) {
      btn.textContent = "VOICE COMMANDS: LISTENING...";
      btn.classList.add('listening');
      btn.setAttribute('aria-pressed', 'true');
    } else {
      btn.textContent = "VOICE COMMANDS: OFF";
      btn.classList.remove('listening');
      btn.setAttribute('aria-pressed', 'false');
      
      const voiceStatus = document.getElementById('voiceStatusText');
      if (voiceStatus) voiceStatus.textContent = "STANDBY";
    }
  }
}

/**
 * Handle incoming recognized voice commands
 * @param {string} transcript The recognized text command in lowercase
 */
function handleVoiceCommand(transcript) {
  // 1. Help/Capabilities check
  if (transcript.includes("what can you do") || transcript.includes("help") || transcript.includes("commands") || transcript.includes("what we can do")) {
    announce("I am NaviSight. You can speak commands to control my dashboard. You can say: One: 'Go to', followed by a landmark name, like 'go to Cafe Central', to set your guidance path. Two: 'Pause scanning' or 'resume scanning' to manage the radar sweep. Three: 'Pulse radar' to emit a manual sonar sweep. Four: 'Mute audio' or 'unmute audio' to silence or play obstacle pings. Five: 'Lock Cafe', 'lock Crosswalk', or 'lock Metro Station' to align the sonar line onto a beacon. Six: 'Reset dashboard' to clear custom obstacles. Seven: 'What can you do' to repeat this command list.", true);
    return;
  }

  // 2. Routing/Guidance
  const navPattern = /(?:go to|navigate to|start guidance to|set destination to|set destination) (.+)/i;
  const navMatch = transcript.match(navPattern);
  if (navMatch) {
    const dest = navMatch[1];
    const destInput = document.getElementById('destInput');
    if (destInput) {
      destInput.value = dest;
      startGuidance();
    }
    return;
  }

  // 3. Pause Map Scanning
  if (transcript.includes("pause scanning") || transcript.includes("pause map") || transcript.includes("pause scan") || transcript.includes("stop scan") || transcript.includes("stop scanning")) {
    toggleSweep(false);
    return;
  }

  // 4. Resume Map Scanning
  if (transcript.includes("resume scanning") || transcript.includes("resume map") || transcript.includes("resume scan") || transcript.includes("start scan") || transcript.includes("start scanning")) {
    toggleSweep(true);
    return;
  }

  // 5. Mute Audio feedback
  if (transcript.includes("mute audio") || transcript.includes("mute sound") || transcript.includes("mute")) {
    soundMuted = true;
    announce("Audio feedback muted.", true);
    return;
  }

  // 6. Unmute Audio feedback
  if (transcript.includes("unmute audio") || transcript.includes("unmute sound") || transcript.includes("unmute") || transcript.includes("activate audio")) {
    soundMuted = false;
    announce("Audio feedback active.", true);
    return;
  }

  // 7. Manual radar sweep pulse
  if (transcript.includes("pulse radar") || transcript.includes("pulse sonar") || transcript.includes("trigger pulse") || transcript.includes("radar pulse") || transcript.includes("ping")) {
    triggerManualPulse();
    return;
  }

  // 8. Clear/Reset dashboard
  if (transcript.includes("reset map") || transcript.includes("reset dashboard") || transcript.includes("reset") || transcript.includes("clear dashboard")) {
    resetMap();
    return;
  }

  // 9. Select beacons
  if (transcript.includes("lock cafe") || transcript.includes("select cafe") || transcript.includes("lock to cafe")) {
    const btn = document.querySelectorAll('.beacon-item')[0];
    if (btn) selectBeacon(btn, 0);
    return;
  }
  if (transcript.includes("lock crosswalk") || transcript.includes("select crosswalk") || transcript.includes("lock to crosswalk")) {
    const btn = document.querySelectorAll('.beacon-item')[1];
    if (btn) selectBeacon(btn, 1);
    return;
  }
  if (transcript.includes("lock metro") || transcript.includes("select metro") || transcript.includes("lock to metro")) {
    const btn = document.querySelectorAll('.beacon-item')[2];
    if (btn) selectBeacon(btn, 2);
    return;
  }

  // Fallback
  announce(`Command not recognized: "${transcript}". Say 'what can you do' to hear the list of valid commands.`, true);
}

// --- SETUP EVENT LISTENERS ON PAGE LOAD ---

window.addEventListener('DOMContentLoaded', () => {
  // Voice Command activation button
  const voiceBtn = document.getElementById('voiceListenBtn');
  if (voiceBtn) {
    voiceBtn.addEventListener('click', toggleVoiceListening);
  }
  // Bind sonar canvas events
  canvas.addEventListener('click', handleCanvasClick);
  canvas.addEventListener('keydown', handleCanvasArrows);

  // Sound simulate button
  document.getElementById('toggleSoundBtn').addEventListener('click', toggleSound);

  // Manual Pulse button
  document.getElementById('pulseBtn').addEventListener('click', triggerManualPulse);

  // Reset button
  document.getElementById('resetScannerBtn').addEventListener('click', resetMap);

  // Route guidance buttons
  document.getElementById('guidanceBtn').addEventListener('click', startGuidance);
  document.getElementById('clearDestBtn').addEventListener('click', () => {
    document.getElementById('destInput').value = '';
    announce("Destination input cleared.");
    document.getElementById('destInput').focus();
  });

  // Beacons click bindings
  document.querySelectorAll('.beacon-item').forEach((btn, index) => {
    btn.addEventListener('click', () => selectBeacon(btn, index));
  });

  // Accessibilty control buttons bindings
  document.getElementById('freqDecBtn').addEventListener('click', () => adjustControl('frequency', 'dec'));
  document.getElementById('freqIncBtn').addEventListener('click', () => adjustControl('frequency', 'inc'));
  document.getElementById('speechDecBtn').addEventListener('click', () => adjustControl('speech', 'dec'));
  document.getElementById('speechIncBtn').addEventListener('click', () => adjustControl('speech', 'inc'));
  document.getElementById('hapticToggleBtn').addEventListener('click', toggleHaptics);
  document.getElementById('engineToggleBtn').addEventListener('click', toggleSpeechEngine);

  // Global Keyboard Shortcuts
  window.addEventListener('keydown', handleKeyboardShortcuts);

  // Welcome announcement (brief instructions)
  setTimeout(() => {
    announce("NaviSight ambient spatial guidance dashboard loaded. Double-press Tab to skip to main content. Press M to unmute and Space to control map scanning.", true);
  }, 1000);

  // Start radar render animation loop
  drawSonar();
});
