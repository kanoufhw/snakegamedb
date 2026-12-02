const GRID_SIZE = 16;
const BOARD_LOGICAL_SIZE = 480;
const CELL_SIZE = BOARD_LOGICAL_SIZE / GRID_SIZE;
const MOVE_INTERVAL_MS = 500;
const COUNTDOWN_SECONDS = 3;

const DIRECTIONS = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }
};

const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

const scoreEl = document.getElementById('score-value');
const statusPillEl = document.getElementById('status-pill');
const startBtn = document.getElementById('start-btn');
const pauseBtn = document.getElementById('pause-btn');

const boardOverlay = document.getElementById('board-overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlaySubtitle = document.getElementById('overlay-subtitle');

const gameOverOverlay = document.getElementById('gameover-overlay');
const gameOverReasonEl = document.getElementById('gameover-reason');
const finalScoreEl = document.getElementById('final-score');
const saveScoreForm = document.getElementById('save-score-form');
const playerNameInput = document.getElementById('player-name');
const saveScoreBtn = document.getElementById('save-score-btn');
const playAgainBtn = document.getElementById('play-again-btn');
const saveFeedbackEl = document.getElementById('save-feedback');

const leaderboardBody = document.getElementById('leaderboard-body');
const leaderboardStatusEl = document.getElementById('leaderboard-status');
const refreshLeaderboardBtn = document.getElementById('refresh-leaderboard-btn');

let gameState = 'idle'; // 'idle' | 'countdown' | 'playing' | 'paused' | 'gameover'
let snake = [];
let direction = DIRECTIONS.Right || { x: 1, y: 0 };
let directionQueue = [];
let food = { x: 11, y: 8 };
let score = 0;

let moveTimerId = null;
let countdownTimerId = null;
let countdownRemaining = 0;
let scoreSavedForCurrentRun = false;

function configureHiDpiCanvas() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = BOARD_LOGICAL_SIZE * dpr;
  canvas.height = BOARD_LOGICAL_SIZE * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function clearTimers() {
  if (moveTimerId !== null) {
    clearInterval(moveTimerId);
    moveTimerId = null;
  }
  if (countdownTimerId !== null) {
    clearInterval(countdownTimerId);
    countdownTimerId = null;
  }
}

function createInitialSnake() {
  return [
    { x: 4, y: 8 },
    { x: 3, y: 8 },
    { x: 2, y: 8 }
  ];
}

function spawnFood(occupiedSnake) {
  const occupied = new Set(occupiedSnake.map((seg) => `${seg.x},${seg.y}`));
  const openCells = [];

  for (let y = 0; y < GRID_SIZE; y += 1) {
    for (let x = 0; x < GRID_SIZE; x += 1) {
      if (!occupied.has(`${x},${y}`)) {
        openCells.push({ x, y });
      }
    }
  }

  if (openCells.length === 0) {
    return null;
  }

  return openCells[Math.floor(Math.random() * openCells.length)];
}

function resetBoardState() {
  snake = createInitialSnake();
  direction = { x: 1, y: 0 };
  directionQueue = [];
  score = 0;
  food = spawnFood(snake) || { x: 11, y: 8 };
  scoreSavedForCurrentRun = false;

  scoreEl.textContent = '0';
  saveScoreBtn.disabled = false;
  saveScoreBtn.textContent = 'Save Score';
  playerNameInput.disabled = false;
  hideSaveFeedback();
  drawBoard();
}

function updateControlsUI() {
  if (gameState === 'idle') {
    startBtn.textContent = 'Start Game';
    startBtn.disabled = false;
    pauseBtn.textContent = 'Pause';
    pauseBtn.disabled = true;
    statusPillEl.textContent = 'Ready to play';
  } else if (gameState === 'countdown') {
    startBtn.textContent = 'Restart';
    startBtn.disabled = false;
    pauseBtn.textContent = 'Pause';
    pauseBtn.disabled = true;
    statusPillEl.textContent = `Starting in ${countdownRemaining}...`;
  } else if (gameState === 'playing') {
    startBtn.textContent = 'Restart';
    startBtn.disabled = false;
    pauseBtn.textContent = 'Pause';
    pauseBtn.disabled = false;
    statusPillEl.textContent = 'Playing';
  } else if (gameState === 'paused') {
    startBtn.textContent = 'Restart';
    startBtn.disabled = false;
    pauseBtn.textContent = 'Resume';
    pauseBtn.disabled = false;
    statusPillEl.textContent = 'Paused';
  } else if (gameState === 'gameover') {
    startBtn.textContent = 'Start Game';
    startBtn.disabled = false;
    pauseBtn.textContent = 'Pause';
    pauseBtn.disabled = true;
    statusPillEl.textContent = 'Game Over';
  }
}

function showBoardOverlay(title, subtitle, isCountdown = false) {
  overlayTitle.textContent = title;
  overlayTitle.classList.toggle('countdown-number', isCountdown);
  overlaySubtitle.textContent = subtitle;
  boardOverlay.classList.remove('hidden');
}

function hideBoardOverlay() {
  boardOverlay.classList.add('hidden');
}

function showSaveFeedback(message, type) {
  saveFeedbackEl.textContent = message;
  saveFeedbackEl.className = `feedback-msg ${type}`;
}

function hideSaveFeedback() {
  saveFeedbackEl.textContent = '';
  saveFeedbackEl.className = 'feedback-msg hidden';
}

function startGame() {
  clearTimers();
  gameOverOverlay.classList.add('hidden');
  resetBoardState();

  gameState = 'countdown';
  countdownRemaining = COUNTDOWN_SECONDS;
  updateControlsUI();
  showBoardOverlay(
    String(countdownRemaining),
    'Get ready! Use Arrow keys to steer.',
    true
  );

  countdownTimerId = setInterval(() => {
    countdownRemaining -= 1;

    if (countdownRemaining > 0) {
      updateControlsUI();
      showBoardOverlay(
        String(countdownRemaining),
        'Get ready! Use Arrow keys to steer.',
        true
      );
      return;
    }

    clearInterval(countdownTimerId);
    countdownTimerId = null;

    gameState = 'playing';
    hideBoardOverlay();
    updateControlsUI();
    moveTimerId = setInterval(stepGame, MOVE_INTERVAL_MS);
  }, 1000);
}

function togglePause() {
  if (gameState === 'playing') {
    clearInterval(moveTimerId);
    moveTimerId = null;
    gameState = 'paused';
    updateControlsUI();
    showBoardOverlay('Paused', 'Press Resume or P to continue.', false);
  } else if (gameState === 'paused') {
    gameState = 'playing';
    hideBoardOverlay();
    updateControlsUI();
    moveTimerId = setInterval(stepGame, MOVE_INTERVAL_MS);
  }
}

function triggerGameOver(reason) {
  clearTimers();
  gameState = 'gameover';
  hideBoardOverlay();
  updateControlsUI();

  finalScoreEl.textContent = String(score);
  gameOverReasonEl.textContent = reason;
  gameOverOverlay.classList.remove('hidden');
  playerNameInput.focus();
}

function stepGame() {
  if (gameState !== 'playing') return;

  if (directionQueue.length > 0) {
    direction = directionQueue.shift();
  }

  const head = snake[0];
  const nextHead = {
    x: head.x + direction.x,
    y: head.y + direction.y
  };

  // Wall collision check
  if (
    nextHead.x < 0 ||
    nextHead.x >= GRID_SIZE ||
    nextHead.y < 0 ||
    nextHead.y >= GRID_SIZE
  ) {
    triggerGameOver('You hit the wall.');
    return;
  }

  const willEat = nextHead.x === food.x && nextHead.y === food.y;
  const bodyToCheck = willEat ? snake : snake.slice(0, -1);

  // Self-collision check
  const hitSelf = bodyToCheck.some(
    (segment) => segment.x === nextHead.x && segment.y === nextHead.y
  );
  if (hitSelf) {
    triggerGameOver('You ran into yourself.');
    return;
  }

  const nextSnake = [nextHead, ...snake];
  if (willEat) {
    score += 1;
    scoreEl.textContent = String(score);
    const nextFood = spawnFood(nextSnake);
    if (!nextFood) {
      snake = nextSnake;
      drawBoard();
      triggerGameOver('Amazing! You cleared the entire board.');
      return;
    }
    food = nextFood;
  } else {
    nextSnake.pop();
  }

  snake = nextSnake;
  drawBoard();
}

function drawBoard() {
  // Background
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, BOARD_LOGICAL_SIZE, BOARD_LOGICAL_SIZE);

  // Subtle grid
  ctx.strokeStyle = '#172236';
  ctx.lineWidth = 1;
  for (let i = 1; i < GRID_SIZE; i += 1) {
    const pos = i * CELL_SIZE;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, BOARD_LOGICAL_SIZE);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(BOARD_LOGICAL_SIZE, pos);
    ctx.stroke();
  }

  // Food
  const foodCenterX = food.x * CELL_SIZE + CELL_SIZE / 2;
  const foodCenterY = food.y * CELL_SIZE + CELL_SIZE / 2;
  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  ctx.arc(foodCenterX, foodCenterY, CELL_SIZE * 0.36, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fed7aa';
  ctx.beginPath();
  ctx.arc(
    foodCenterX - CELL_SIZE * 0.1,
    foodCenterY - CELL_SIZE * 0.1,
    CELL_SIZE * 0.1,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Snake segments (tail to head)
  for (let i = snake.length - 1; i >= 0; i -= 1) {
    const seg = snake[i];
    const isHead = i === 0;
    const pad = isHead ? 2 : 3;
    const x = seg.x * CELL_SIZE + pad;
    const y = seg.y * CELL_SIZE + pad;
    const size = CELL_SIZE - pad * 2;

    ctx.fillStyle = isHead ? '#4ade80' : '#22c55e';
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, isHead ? 7 : 5);
    ctx.fill();

    if (isHead) {
      ctx.fillStyle = '#052e16';
      const eyeOffsetX = direction.x === 0 ? 5 : direction.x > 0 ? 7 : -7;
      const eyeOffsetY = direction.y === 0 ? 5 : direction.y > 0 ? 7 : -7;
      const cx = seg.x * CELL_SIZE + CELL_SIZE / 2;
      const cy = seg.y * CELL_SIZE + CELL_SIZE / 2;

      if (direction.x !== 0) {
        ctx.beginPath();
        ctx.arc(cx + eyeOffsetX, cy - 5, 2.3, 0, Math.PI * 2);
        ctx.arc(cx + eyeOffsetX, cy + 5, 2.3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(cx - 5, cy + eyeOffsetY, 2.3, 0, Math.PI * 2);
        ctx.arc(cx + 5, cy + eyeOffsetY, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function enqueueDirection(nextDir) {
  const lastPlanned =
    directionQueue.length > 0
      ? directionQueue[directionQueue.length - 1]
      : direction;

  const isSame = nextDir.x === lastPlanned.x && nextDir.y === lastPlanned.y;
  const isOpposite =
    nextDir.x + lastPlanned.x === 0 && nextDir.y + lastPlanned.y === 0;

  if (!isSame && !isOpposite && directionQueue.length < 2) {
    directionQueue.push(nextDir);
  }
}

document.addEventListener('keydown', (event) => {
  const activeTag = document.activeElement?.tagName;
  const isTyping = activeTag === 'INPUT' || activeTag === 'TEXTAREA';

  if (event.key in DIRECTIONS) {
    if (isTyping) return;
    event.preventDefault();
    if (gameState === 'playing' || gameState === 'countdown') {
      enqueueDirection(DIRECTIONS[event.key]);
    }
    return;
  }

  if ((event.key === 'p' || event.key === 'P') && !isTyping) {
    if (gameState === 'playing' || gameState === 'paused') {
      event.preventDefault();
      togglePause();
    }
  }
});

startBtn.addEventListener('click', startGame);
playAgainBtn.addEventListener('click', startGame);
pauseBtn.addEventListener('click', togglePause);
refreshLeaderboardBtn.addEventListener('click', loadLeaderboard);

saveScoreForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (scoreSavedForCurrentRun) return;

  hideSaveFeedback();
  const trimmedName = playerNameInput.value.trim();

  if (!trimmedName) {
    showSaveFeedback('Please enter your name before saving.', 'error');
    playerNameInput.focus();
    return;
  }

  if (trimmedName.length > 100) {
    showSaveFeedback('Player name must be 100 characters or fewer.', 'error');
    playerNameInput.focus();
    return;
  }

  saveScoreBtn.disabled = true;
  saveScoreBtn.textContent = 'Saving...';

  try {
    const response = await fetch('/api/scores', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        player_name: trimmedName,
        score
      })
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || `Request failed with status ${response.status}.`);
    }

    scoreSavedForCurrentRun = true;
    playerNameInput.disabled = true;
    saveScoreBtn.textContent = 'Saved';
    showSaveFeedback(
      `Score (${score}) saved for ${data.entry?.player_name || trimmedName}!`,
      'success'
    );

    await loadLeaderboard();
  } catch (err) {
    saveScoreBtn.disabled = false;
    saveScoreBtn.textContent = 'Save Score';
    showSaveFeedback(
      err instanceof Error ? err.message : 'Unable to save score.',
      'error'
    );
  }
});

async function loadLeaderboard() {
  leaderboardStatusEl.textContent = 'Loading leaderboard...';
  leaderboardStatusEl.className = 'leaderboard-status';

  try {
    const response = await fetch('/api/leaderboard?limit=10');
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || `Request failed with status ${response.status}.`);
    }

    const entries = Array.isArray(data.leaderboard) ? data.leaderboard : [];
    leaderboardBody.replaceChildren();

    if (entries.length === 0) {
      leaderboardStatusEl.textContent =
        'No scores saved yet. Play a game to take #1!';
      return;
    }

    leaderboardStatusEl.textContent = `Showing top ${entries.length} score${
      entries.length === 1 ? '' : 's'
    }`;

    const dateFormatter = new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });

    entries.forEach((entry, index) => {
      const tr = document.createElement('tr');

      const rankTd = document.createElement('td');
      rankTd.textContent = String(index + 1);

      const nameTd = document.createElement('td');
      nameTd.className = 'player-name-cell';
      nameTd.textContent = entry.player_name;
      nameTd.title = entry.player_name;

      const scoreTd = document.createElement('td');
      scoreTd.className = 'num-col';
      scoreTd.textContent = String(entry.score);

      const dateTd = document.createElement('td');
      const parsedDate = new Date(entry.played_at);
      dateTd.textContent = Number.isNaN(parsedDate.getTime())
        ? '—'
        : dateFormatter.format(parsedDate);

      tr.append(rankTd, nameTd, scoreTd, dateTd);
      leaderboardBody.appendChild(tr);
    });
  } catch (err) {
    leaderboardStatusEl.textContent =
      err instanceof Error ? err.message : 'Could not load leaderboard.';
    leaderboardStatusEl.className = 'leaderboard-status error';
  }
}

configureHiDpiCanvas();
resetBoardState();
updateControlsUI();
loadLeaderboard();
