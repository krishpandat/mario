const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const hudScore = document.getElementById("hud-score");
const hudCoins = document.getElementById("hud-coins");
const hudTime = document.getElementById("hud-time");
const modeToggle = document.getElementById("mode-toggle");
const micStatus = document.getElementById("mic-status");
const voiceCommand = document.getElementById("voice-command");
const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlay-title");
const overlaySubtitle = document.getElementById("overlay-subtitle");

ctx.imageSmoothingEnabled = false;

const TILE = 32;
const GRAVITY = 0.6;
const MAX_FALL = 12;
const JUMP_SPEED = -15;
const COYOTE_TIME = 0.12;
const JUMP_BUFFER = 0.18;
const AUTO_JUMP_LOOKAHEAD = 12;
const AUTO_JUMP_RANGE = 140;
const AUTO_JUMP_MIN_RISE = 20;
const AUTO_JUMP_MAX_RISE = 180;
const STOP_HOLD = 0.6;
const LEVEL_TILES = 220;
const LEVEL_WIDTH = LEVEL_TILES * TILE;
const GROUND_HEIGHT = 64;

const keys = new Set();
const leftKeys = new Set(["ArrowLeft", "KeyA"]);
const rightKeys = new Set(["ArrowRight", "KeyD"]);
const jumpKeys = new Set(["Space", "ArrowUp", "KeyW"]);

let state = "title";
let player = null;
let level = null;
let timeLeft = 200;
let lastTime = performance.now();
let hitFlash = 0;
let audioCtx = null;

let controlMode = "human";
let recognition = null;
let voiceIntent = {
  dir: 0,
  jump: false,
  lastCommand: 0,
  stopUntil: 0,
};
let micSupported = false;

const colors = {
  grass: "#39b84b",
  earth: "#a35c2c",
  earthDark: "#6f3b1c",
  coin: "#f6d048",
  coinGlow: "rgba(255, 235, 170, 0.6)",
  enemy: "#8f5a2b",
  enemyDark: "#5c3718",
  playerHat: "#e5483f",
  playerSuit: "#2c6bed",
  playerSkin: "#f1c27d",
  playerBoot: "#423024",
  flag: "#2c6bed",
  flagPole: "#d9d9d9",
};

const SpeechRecognition =
  window.SpeechRecognition || window.webkitSpeechRecognition || null;
micSupported = Boolean(SpeechRecognition);

function buildLevel() {
  const platforms = [];
  const coins = [];
  const enemies = [];
  const clouds = [];
  const hills = [];
  const groundY = canvas.height - GROUND_HEIGHT;

  const addGroundSegment = (startTile, length) => {
    platforms.push({
      x: startTile * TILE,
      y: groundY,
      w: length * TILE,
      h: GROUND_HEIGHT,
      type: "ground",
    });
  };

  const addPlatform = (x, y, width) => {
    platforms.push({
      x,
      y,
      w: width,
      h: 16,
      type: "platform",
    });
  };

  addGroundSegment(0, 24);
  addGroundSegment(28, 20);
  addGroundSegment(52, 20);
  addGroundSegment(76, 18);
  addGroundSegment(98, 22);
  addGroundSegment(124, 26);
  addGroundSegment(154, 28);
  addGroundSegment(186, 30);

  addPlatform(6 * TILE, groundY - 150, 4 * TILE);
  addPlatform(16 * TILE, groundY - 110, 3 * TILE);
  addPlatform(28 * TILE, groundY - 200, 4 * TILE);
  addPlatform(44 * TILE, groundY - 150, 5 * TILE);
  addPlatform(60 * TILE, groundY - 215, 4 * TILE);
  addPlatform(76 * TILE, groundY - 135, 4 * TILE);
  addPlatform(94 * TILE, groundY - 185, 5 * TILE);
  addPlatform(114 * TILE, groundY - 120, 3 * TILE);
  addPlatform(132 * TILE, groundY - 210, 5 * TILE);
  addPlatform(154 * TILE, groundY - 160, 4 * TILE);

  platforms
    .filter((platform) => platform.type === "platform")
    .forEach((platform) => {
      const count = Math.floor(platform.w / TILE);
      for (let i = 0; i < count; i += 1) {
        coins.push({
          x: platform.x + i * TILE + TILE / 2,
          y: platform.y - 18,
          r: 8,
          collected: false,
        });
      }
    });

  const groundCoins = [
    6, 8, 10, 12, 26, 28, 32, 48, 52, 64, 76, 78, 100, 102, 120, 122, 148,
    150, 168,
  ];
  groundCoins.forEach((tile) => {
    coins.push({
      x: tile * TILE + TILE / 2,
      y: groundY - 32,
      r: 8,
      collected: false,
    });
  });

  const enemyTiles = [10, 28, 46, 62, 82, 104, 126, 152, 170];
  enemyTiles.forEach((tile) => {
    enemies.push({
      x: tile * TILE,
      y: groundY - 32,
      w: 28,
      h: 28,
      vx: -1.2,
      vy: 0,
      alive: true,
    });
  });

  for (let i = 0; i < 12; i += 1) {
    clouds.push({
      x: i * 380 + 80,
      y: 60 + (i % 3) * 40,
      w: 120 + (i % 2) * 40,
      speed: 0.15 + (i % 4) * 0.03,
    });
  }

  for (let i = 0; i < 9; i += 1) {
    hills.push({
      x: i * 500 + 120,
      y: groundY - 40,
      w: 200 + (i % 3) * 40,
      h: 120 + (i % 2) * 30,
    });
  }

  const goal = {
    x: LEVEL_WIDTH - 120,
    y: groundY - 190,
    w: 24,
    h: 190,
  };

  return { platforms, traps: [], coins, enemies, clouds, hills, groundY, goal };
}

function createPlayer() {
  return {
    x: 120,
    y: level.groundY - 48,
    w: 32,
    h: 48,
    vx: 0,
    vy: 0,
    grounded: false,
    jumpHeld: false,
    coyoteTime: 0,
    jumpBuffer: 0,
    score: 0,
    coins: 0,
  };
}

function updateMicStatus(text) {
  micStatus.textContent = text;
}

function updateVoiceCommand(text) {
  voiceCommand.textContent = `Command: ${text}`;
}

function setControlMode(nextMode) {
  controlMode = nextMode;
  modeToggle.textContent =
    controlMode === "ai" ? "Mode: AI Voice" : "Mode: Human";

  if (controlMode === "ai") {
    if (!micSupported) {
      updateMicStatus("Mic: Unsupported");
      controlMode = "human";
      modeToggle.textContent = "Mode: Human";
      return;
    }
    startVoiceRecognition();
  } else {
    stopVoiceRecognition();
    updateMicStatus("Mic: Off");
  }
}

function toggleControlMode() {
  setControlMode(controlMode === "ai" ? "human" : "ai");
}

function initVoiceRecognition() {
  if (!micSupported || recognition) {
    return;
  }
  recognition = new SpeechRecognition();
  recognition.lang = "en-US";
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  recognition.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      if (!result) {
        continue;
      }
      const transcript = result[0].transcript.toLowerCase();
      handleVoiceCommand(transcript);
      if (result.isFinal) {
        break;
      }
    }
  };

  recognition.onerror = () => {
    updateMicStatus("Mic: Error");
  };

  recognition.onend = () => {
    if (controlMode === "ai") {
      startVoiceRecognition();
    }
  };
}

function startVoiceRecognition() {
  initVoiceRecognition();
  if (!recognition) {
    return;
  }
  try {
    recognition.start();
    updateMicStatus("Mic: Listening");
  } catch (error) {
    updateMicStatus("Mic: Busy");
  }
}

function stopVoiceRecognition() {
  if (recognition) {
    recognition.stop();
  }
}

function handleVoiceCommand(transcript) {
  const text = transcript.toLowerCase();
  updateVoiceCommand(text);
  if (text.includes("left")) {
    voiceIntent.dir = -1;
  }
  if (text.includes("right")) {
    voiceIntent.dir = 1;
  }
  if (text.includes("stop") || text.includes("stay") || text.includes("halt")) {
    voiceIntent.dir = 0;
    voiceIntent.stopUntil = performance.now() + STOP_HOLD * 1000;
    if (player) {
      player.vx = 0;
    }
  }
  if (text.includes("jump") || text.includes("hop")) {
    voiceIntent.jump = true;
  }
  voiceIntent.lastCommand = performance.now();
}

function isDown(set) {
  for (const code of set) {
    if (keys.has(code)) {
      return true;
    }
  }
  return false;
}

function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

function rectsTouch(a, b) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y <= b.y + b.h &&
    a.y + a.h >= b.y
  );
}

function hasGroundAt(x, y) {
  for (const platform of level.platforms) {
    if (x >= platform.x && x <= platform.x + platform.w) {
      if (y >= platform.y && y <= platform.y + platform.h + 2) {
        return true;
      }
    }
  }
  return false;
}

function shouldTurnAtEdge(entity) {
  if (!entity.grounded || entity.vx === 0) {
    return false;
  }
  const footY = entity.y + entity.h + 1;
  const frontX =
    entity.vx > 0 ? entity.x + entity.w + 6 : entity.x - 6;
  return !hasGroundAt(frontX, footY);
}

function shouldAutoJump(dir) {
  if (!player.grounded || dir === 0) {
    return false;
  }

  const footY = player.y + player.h + 1;
  const frontX =
    dir > 0
      ? player.x + player.w + AUTO_JUMP_LOOKAHEAD
      : player.x - AUTO_JUMP_LOOKAHEAD;

  if (!hasGroundAt(frontX, footY)) {
    return true;
  }

  const leadMin =
    dir > 0 ? player.x + player.w + 6 : player.x - AUTO_JUMP_RANGE;
  const leadMax =
    dir > 0 ? player.x + player.w + AUTO_JUMP_RANGE : player.x - 6;

  for (const platform of level.platforms) {
    const rise = player.y - platform.y;
    if (rise < AUTO_JUMP_MIN_RISE || rise > AUTO_JUMP_MAX_RISE) {
      continue;
    }
    const overlap =
      platform.x < leadMax && platform.x + platform.w > leadMin;
    if (overlap) {
      return true;
    }
  }

  return false;
}

function getEnemyAvoidance() {
  if (!level || !player) {
    return { dir: 0, jump: false };
  }
  for (const enemy of level.enemies) {
    if (!enemy.alive) {
      continue;
    }
    const dx = enemy.x - player.x;
    const dy = Math.abs(enemy.y - player.y);
    if (Math.abs(dx) < 90 && dy < 40) {
      return {
        dir: dx > 0 ? -1 : 1,
        jump: player.grounded,
      };
    }
  }
  return { dir: 0, jump: false };
}

function getMovementInput() {
  if (controlMode === "ai") {
    let dir = voiceIntent.dir;
    let jump = false;

    if (performance.now() < voiceIntent.stopUntil) {
      return { dir: 0, jump: false, hardStop: true };
    }

    if (voiceIntent.jump) {
      jump = true;
      voiceIntent.jump = false;
    }

    const avoidance = getEnemyAvoidance();
    if (avoidance.dir !== 0) {
      dir = avoidance.dir;
    }
    if (avoidance.jump) {
      jump = true;
    }
    if (shouldAutoJump(dir)) {
      jump = true;
    }
    return { dir, jump, hardStop: false };
  }

  const movingLeft = isDown(leftKeys);
  const movingRight = isDown(rightKeys);
  const jump = isDown(jumpKeys);
  const dir = movingLeft ? -1 : movingRight ? 1 : 0;
  return { dir, jump, hardStop: false };
}

function moveEntity(entity, platforms, options = {}) {
  const allowHorizontal = options.horizontal !== false;
  const allowVertical = options.vertical !== false;

  if (allowHorizontal) {
    entity.x += entity.vx;
    for (const platform of platforms) {
      if (rectsOverlap(entity, platform)) {
        if (entity.vx > 0) {
          entity.x = platform.x - entity.w;
        } else if (entity.vx < 0) {
          entity.x = platform.x + platform.w;
        }
        entity.vx = 0;
      }
    }
  } else {
    entity.x += entity.vx;
  }

  if (allowVertical) {
    entity.y += entity.vy;
    entity.grounded = false;
    for (const platform of platforms) {
      if (rectsOverlap(entity, platform)) {
        if (entity.vy > 0) {
          entity.y = platform.y - entity.h;
          entity.vy = 0;
          entity.grounded = true;
        } else if (entity.vy < 0) {
          entity.y = platform.y + platform.h;
          entity.vy = 0;
        }
      }
    }
  } else {
    entity.y += entity.vy;
  }
}

function resetGame() {
  level = buildLevel();
  player = createPlayer();
  timeLeft = 200;
  setOverlay(
    "Press Enter",
    "Arrow keys or A/D to move. Space/Up/W to jump. Press T for AI voice. Voice: left, right, stop, jump."
  );
  showOverlay(true);
}

function setOverlay(title, subtitle) {
  overlayTitle.textContent = title;
  overlaySubtitle.textContent = subtitle;
}

function showOverlay(show) {
  overlay.classList.toggle("hidden", !show);
}

function startGame() {
  if (state === "playing") {
    return;
  }
  resetGame();
  state = "playing";
  showOverlay(false);
}

function endGame(result) {
  state = result;
  const message =
    result === "win" ? "You reached the flag!" : "Ouch! Try again?";
  setOverlay(message, "Press Enter to restart.");
  showOverlay(true);
  if (result === "gameover") {
    hitFlash = 0.35;
    playHitSound();
  }
}

function updateHud() {
  hudScore.textContent = `Score ${player.score.toString().padStart(4, "0")}`;
  hudCoins.textContent = `Coins ${player.coins}`;
  hudTime.textContent = `Time ${Math.max(0, Math.ceil(timeLeft))
    .toString()
    .padStart(3, "0")}`;
}

function updatePlayer(dt) {
  const isAi = controlMode === "ai";
  const accel = isAi ? 1.1 : 0.6;
  const maxSpeed = isAi ? 6.4 : 5.2;
  const friction = 0.82;

  const input = getMovementInput();
  const dir = input.dir;
  const jumpPressed = input.jump && !player.jumpHeld;
  player.jumpHeld = input.jump;

  if (input.hardStop) {
    player.vx = 0;
  }

  if (dir < 0) {
    player.vx = Math.max(player.vx - accel, -maxSpeed);
  } else if (dir > 0) {
    player.vx = Math.min(player.vx + accel, maxSpeed);
  } else {
    player.vx *= friction;
    if (Math.abs(player.vx) < 0.1) {
      player.vx = 0;
    }
  }

  if (jumpPressed) {
    player.jumpBuffer = JUMP_BUFFER;
  } else {
    player.jumpBuffer = Math.max(0, player.jumpBuffer - dt);
  }

  if (player.grounded) {
    player.coyoteTime = COYOTE_TIME;
  } else {
    player.coyoteTime = Math.max(0, player.coyoteTime - dt);
  }

  if (player.jumpBuffer > 0 && player.coyoteTime > 0) {
    player.vy = JUMP_SPEED;
    player.grounded = false;
    player.jumpBuffer = 0;
    player.coyoteTime = 0;
  }

  player.vy = Math.min(player.vy + GRAVITY, MAX_FALL);

  moveEntity(player, level.platforms);

  if (player.x < 0) {
    player.x = 0;
    player.vx = 0;
  }
  if (player.x + player.w > LEVEL_WIDTH) {
    player.x = LEVEL_WIDTH - player.w;
    player.vx = 0;
  }

  if (player.y > canvas.height + 200) {
    endGame("gameover");
  }
}

function updateEnemies() {
  level.enemies.forEach((enemy) => {
    if (!enemy.alive) {
      return;
    }
    enemy.vy = Math.min(enemy.vy + GRAVITY, MAX_FALL);
    enemy.vx = enemy.vx === 0 ? -1.2 : enemy.vx;
    if (shouldTurnAtEdge(enemy)) {
      enemy.vx *= -1;
    }
    moveEntity(enemy, level.platforms);
    if (enemy.grounded && enemy.vx === 0) {
      enemy.vx = Math.random() > 0.5 ? 1.2 : -1.2;
    }
    if (enemy.x < 0) {
      enemy.x = 0;
      enemy.vx *= -1;
    }
    if (enemy.x + enemy.w > LEVEL_WIDTH) {
      enemy.x = LEVEL_WIDTH - enemy.w;
      enemy.vx *= -1;
    }
    if (enemy.y > canvas.height + 200) {
      enemy.alive = false;
    }
  });
}

function handleInteractions() {
  level.coins.forEach((coin) => {
    if (coin.collected) {
      return;
    }
    const dx = player.x + player.w / 2 - coin.x;
    const dy = player.y + player.h / 2 - coin.y;
    if (Math.hypot(dx, dy) < coin.r + 12) {
      coin.collected = true;
      player.coins += 1;
      player.score += 50;
    }
  });

  level.enemies.forEach((enemy) => {
    if (!enemy.alive) {
      return;
    }
    if (rectsOverlap(player, enemy)) {
      endGame("gameover");
    }
  });

  if (rectsOverlap(player, level.goal)) {
    endGame("win");
  }
}

function update(dt) {
  timeLeft -= dt;
  if (timeLeft <= 0) {
    endGame("gameover");
    return;
  }
  updatePlayer(dt);
  updateEnemies();
  handleInteractions();
  updateHud();
  hitFlash = Math.max(0, hitFlash - dt);
}

function drawBackground(cameraX) {
  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, "#9fd3ff");
  gradient.addColorStop(0.5, "#6fb2ff");
  gradient.addColorStop(1, "#4a7bd4");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  ctx.beginPath();
  ctx.arc(90, 90, 32, 0, Math.PI * 2);
  ctx.fill();

  level.clouds.forEach((cloud) => {
    const x = cloud.x - cameraX * cloud.speed;
    if (x < -200 || x > canvas.width + 200) {
      return;
    }
    ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
    ctx.beginPath();
    ctx.ellipse(x, cloud.y, cloud.w * 0.4, 18, 0, 0, Math.PI * 2);
    ctx.ellipse(x + cloud.w * 0.2, cloud.y - 8, cloud.w * 0.3, 14, 0, 0, Math.PI * 2);
    ctx.ellipse(x - cloud.w * 0.2, cloud.y - 6, cloud.w * 0.35, 16, 0, 0, Math.PI * 2);
    ctx.fill();
  });

  level.hills.forEach((hill, index) => {
    const x = hill.x - cameraX * 0.35;
    if (x < -300 || x > canvas.width + 300) {
      return;
    }
    ctx.fillStyle = index % 2 === 0 ? "#4aa66a" : "#3e8f5a";
    ctx.beginPath();
    ctx.ellipse(x, hill.y, hill.w, hill.h, 0, Math.PI, Math.PI * 2);
    ctx.fill();
  });
}

function drawPlatforms(cameraX) {
  level.platforms.forEach((platform) => {
    const x = platform.x - cameraX;
    if (x < -platform.w || x > canvas.width + platform.w) {
      return;
    }
    ctx.fillStyle = colors.earth;
    ctx.fillRect(x, platform.y, platform.w, platform.h);
    ctx.fillStyle = colors.earthDark;
    ctx.fillRect(x, platform.y + platform.h - 8, platform.w, 8);
    ctx.fillStyle = colors.grass;
    ctx.fillRect(x, platform.y, platform.w, 8);
  });
}

function drawCoins(cameraX) {
  level.coins.forEach((coin) => {
    if (coin.collected) {
      return;
    }
    const x = coin.x - cameraX;
    if (x < -20 || x > canvas.width + 20) {
      return;
    }
    ctx.fillStyle = colors.coinGlow;
    ctx.beginPath();
    ctx.arc(x, coin.y, coin.r + 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = colors.coin;
    ctx.beginPath();
    ctx.arc(x, coin.y, coin.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff3b0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, coin.y - 4);
    ctx.lineTo(x, coin.y + 4);
    ctx.stroke();
  });
}

function drawEnemies(cameraX) {
  level.enemies.forEach((enemy) => {
    if (!enemy.alive) {
      return;
    }
    const x = enemy.x - cameraX;
    ctx.fillStyle = colors.enemy;
    ctx.fillRect(x, enemy.y, enemy.w, enemy.h);
    ctx.fillStyle = colors.enemyDark;
    ctx.fillRect(x, enemy.y + enemy.h - 6, enemy.w, 6);
    ctx.fillStyle = "#fff";
    ctx.fillRect(x + 6, enemy.y + 8, 6, 6);
    ctx.fillRect(x + 16, enemy.y + 8, 6, 6);
    ctx.fillStyle = "#000";
    ctx.fillRect(x + 8, enemy.y + 10, 2, 2);
    ctx.fillRect(x + 18, enemy.y + 10, 2, 2);
  });
}

function drawPlayer(cameraX) {
  const x = player.x - cameraX;
  const y = player.y;

  ctx.fillStyle = colors.playerHat;
  ctx.fillRect(x + 4, y + 2, 24, 10);
  ctx.fillStyle = colors.playerSkin;
  ctx.fillRect(x + 6, y + 12, 20, 12);
  ctx.fillStyle = colors.playerSuit;
  ctx.fillRect(x + 4, y + 24, 24, 16);
  ctx.fillStyle = colors.playerBoot;
  ctx.fillRect(x + 2, y + 40, 12, 8);
  ctx.fillRect(x + 18, y + 40, 12, 8);
}

function drawGoal(cameraX) {
  const x = level.goal.x - cameraX;
  ctx.fillStyle = colors.flagPole;
  ctx.fillRect(x, level.goal.y, 6, level.goal.h);
  ctx.fillStyle = colors.flag;
  ctx.beginPath();
  ctx.moveTo(x + 6, level.goal.y + 10);
  ctx.lineTo(x + 46, level.goal.y + 24);
  ctx.lineTo(x + 6, level.goal.y + 38);
  ctx.closePath();
  ctx.fill();
}

function playHitSound() {
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    const now = audioCtx.currentTime;
    const oscillator = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    oscillator.type = "square";
    oscillator.frequency.setValueAtTime(220, now);
    oscillator.frequency.exponentialRampToValueAtTime(80, now + 0.12);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.3, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    oscillator.connect(gain);
    gain.connect(audioCtx.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.2);
  } catch (error) {
    // Ignore audio errors (autoplay restrictions, etc.)
  }
}

function draw() {
  const cameraX = Math.max(
    0,
    Math.min(player.x - canvas.width * 0.4, LEVEL_WIDTH - canvas.width)
  );

  drawBackground(cameraX);
  drawPlatforms(cameraX);
  drawGoal(cameraX);
  drawCoins(cameraX);
  drawEnemies(cameraX);
  drawPlayer(cameraX);

  if (hitFlash > 0) {
    ctx.fillStyle = `rgba(255, 80, 80, ${Math.min(hitFlash, 0.4)})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
}

function loop(now) {
  const dt = Math.min(0.033, (now - lastTime) / 1000);
  lastTime = now;

  if (state === "playing") {
    update(dt);
  }
  draw();

  requestAnimationFrame(loop);
}

window.addEventListener("keydown", (event) => {
  if (
    ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(
      event.code
    )
  ) {
    event.preventDefault();
  }
  if (event.code === "KeyT") {
    toggleControlMode();
    return;
  }
  keys.add(event.code);
  if (event.code === "Enter" && state !== "playing") {
    startGame();
  }
});

window.addEventListener("keyup", (event) => {
  keys.delete(event.code);
});

modeToggle.addEventListener("click", () => {
  toggleControlMode();
});

if (!micSupported) {
  updateMicStatus("Mic: Unsupported");
} else {
  updateMicStatus("Mic: Off");
}
updateVoiceCommand("-");

resetGame();
updateHud();
requestAnimationFrame(loop);
