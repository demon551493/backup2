(() => {
  const canvas = document.querySelector('#gameCanvas');
  const ctx = canvas.getContext('2d');
  const $ = (selector) => document.querySelector(selector);
  const W = canvas.width, H = canvas.height;
  const paddle = { width: 12, height: 92, speed: 440 };
  const ball = { x: W / 2, y: H / 2, radius: 8, vx: 350, vy: 150 };
  const state = { leftY: H / 2, rightY: H / 2, leftScore: 0, rightScore: 0 };
  const keys = new Set();
  let mode = 'local', running = false, gameOver = false, lastTime = 0;
  let role = 'host', channel = null, localY = H / 2, remoteY = H / 2;
  let pc = null, lastPacket = 0, touchActive = false, setupInProgress = false;

  function updateScore() {
    $('#playerScore').textContent = state.leftScore;
    $('#opponentScore').textContent = state.rightScore;
  }
  function setStatus(text, online = false, waiting = false) {
    $('#statusText').textContent = text;
    $('#statusDot').classList.toggle('online', online);
    $('#statusDot').classList.toggle('waiting', waiting);
  }
  function setOverlay(title, message, button = 'START GAME') {
    $('#overlayTitle').textContent = title;
    $('#overlayMessage').textContent = message;
    $('#startButton').textContent = button;
    $('#gameOverlay').classList.remove('hidden');
  }
  function serve(direction = Math.random() < .5 ? -1 : 1) {
    ball.x = W / 2;
    ball.y = H / 2;
    const angle = (Math.random() * .7 - .35);
    const speed = 350;
    ball.vx = Math.cos(angle) * speed * direction;
    ball.vy = Math.sin(angle) * speed;
  }
  function resetMatch() {
    state.leftScore = 0;
    state.rightScore = 0;
    state.leftY = state.rightY = H / 2;
    localY = remoteY = H / 2;
    updateScore();
    serve();
    gameOver = false;
  }
  function clampPaddles() {
    state.leftY = Math.max(paddle.height / 2, Math.min(H - paddle.height / 2, state.leftY));
    state.rightY = Math.max(paddle.height / 2, Math.min(H - paddle.height / 2, state.rightY));
  }
  function movePlayer(dt) {
    const up = keys.has('ArrowUp') || keys.has('w') || keys.has('W');
    const down = keys.has('ArrowDown') || keys.has('s') || keys.has('S');
    const direction = (down ? 1 : 0) - (up ? 1 : 0);

    if (mode === 'online' && role === 'guest') {
      if (direction) localY += direction * paddle.speed * dt;
      localY = Math.max(paddle.height / 2, Math.min(H - paddle.height / 2, localY));
      state.rightY = localY;
      if (channel?.readyState === 'open') channel.send(JSON.stringify({ type: 'paddle', y: localY }));
    } else {
      if (direction) localY += direction * paddle.speed * dt;
      localY = Math.max(paddle.height / 2, Math.min(H - paddle.height / 2, localY));
      state.leftY = localY;
    }
  }
  function updateAI(dt) {
    const target = ball.y + (ball.vx > 0 ? ball.vy * .10 : 0);
    const difference = target - state.rightY;
    state.rightY += Math.sign(difference) * Math.min(Math.abs(difference), 300 * dt);
  }
  function scorePoint(side) {
    state[side === 'left' ? 'leftScore' : 'rightScore']++;
    updateScore();

    const winner = state.leftScore >= 7 || state.rightScore >= 7;
    if (winner) {
      running = false;
      gameOver = true;
      const didWin = state.leftScore >= 7;
      setOverlay(didWin ? 'You win!' : 'Match over', didWin ? 'A perfect rally. Ready for another?' : 'Nice try. Run it back?', 'PLAY AGAIN');
      if (mode === 'online' && role === 'host' && channel?.readyState === 'open') {
        channel.send(JSON.stringify({ type: 'gameover', leftScore: state.leftScore, rightScore: state.rightScore }));
      }
    } else {
      serve(side === 'left' ? -1 : 1);
    }
  }
  function bounceOffWalls() {
    if (ball.y - ball.radius <= 0) {
      ball.y = ball.radius;
      ball.vy = Math.abs(ball.vy);
    } else if (ball.y + ball.radius >= H) {
      ball.y = H - ball.radius;
      ball.vy = -Math.abs(ball.vy);
    }
  }
  function simulate(dt) {
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    bounceOffWalls();

    const leftX = 34;
    const rightX = W - 34 - paddle.width;

    if (ball.vx < 0 && ball.x - ball.radius <= leftX + paddle.width && ball.x > leftX && Math.abs(ball.y - state.leftY) < paddle.height / 2 + ball.radius) {
      ball.x = leftX + paddle.width + ball.radius;
      ball.vx = Math.abs(ball.vx) * 1.045;
      ball.vy += ((ball.y - state.leftY) / (paddle.height / 2)) * 115;
    }
    if (ball.vx > 0 && ball.x + ball.radius >= rightX && ball.x < rightX + paddle.width && Math.abs(ball.y - state.rightY) < paddle.height / 2 + ball.radius) {
      ball.x = rightX - ball.radius;
      ball.vx = -Math.abs(ball.vx) * 1.045;
      ball.vy += ((ball.y - state.rightY) / (paddle.height / 2)) * 115;
    }

    if (ball.x < -ball.radius) scorePoint('right');
    if (ball.x > W + ball.radius) scorePoint('left');
    clampPaddles();
  }
  function roundedRect(context, x, y, width, height, radius) {
    if (typeof context.roundRect === 'function') {
      context.beginPath();
      context.roundRect(x, y, width, height, radius);
    } else {
      context.beginPath();
      context.moveTo(x + radius, y);
      context.lineTo(x + width - radius, y);
      context.quadraticCurveTo(x + width, y, x + width, y + radius);
      context.lineTo(x + width, y + height - radius);
      context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
      context.lineTo(x + radius, y + height);
      context.quadraticCurveTo(x, y + height, x, y + height - radius);
      context.lineTo(x, y + radius);
      context.quadraticCurveTo(x, y, x + radius, y);
    }
  }
  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#091522'; ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, 360);
    glow.addColorStop(0, '#13283a'); glow.addColorStop(1, '#091522');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

    ctx.setLineDash([9, 12]); ctx.strokeStyle = '#47607466'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(W / 2, 18); ctx.lineTo(W / 2, H - 18); ctx.stroke(); ctx.setLineDash([]);

    const leftX = 34, rightX = W - 34 - paddle.width;
    ctx.shadowBlur = 18; ctx.shadowColor = '#5be3d3'; ctx.fillStyle = '#5be3d3';
    roundedRect(ctx, leftX, state.leftY - paddle.height / 2, paddle.width, paddle.height, 6); ctx.fill();

    ctx.shadowColor = '#a796ff'; ctx.fillStyle = '#a796ff';
    roundedRect(ctx, rightX, state.rightY - paddle.height / 2, paddle.width, paddle.height, 6); ctx.fill();

    ctx.shadowBlur = 22; ctx.shadowColor = '#effffc'; ctx.fillStyle = '#effffc';
    ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
  }
  function loop(now) {
    const dt = Math.min((now - lastTime) / 1000 || 0, .035); lastTime = now;
    if (running) {
      movePlayer(dt);
      if (mode === 'online') {
        if (role === 'host') {
          state.rightY += (remoteY - state.rightY) * Math.min(1, dt * 18);
          simulate(dt);
          if (channel?.readyState === 'open' && now - lastPacket > 30) {
            channel.send(JSON.stringify({ type: 'state', ballX: ball.x, ballY: ball.y, leftY: state.leftY, rightY: state.rightY, leftScore: state.leftScore, rightScore: state.rightScore, running, gameOver }));
            lastPacket = now;
          }
        }
      } else {
        updateAI(dt);
        simulate(dt);
      }
    }
    draw();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame((now) => { lastTime = now; loop(now); });

  function mapPointer(event) {
    const rect = canvas.getBoundingClientRect();
    const y = ((event.clientY - rect.top) / rect.height) * H;
    localY = Math.max(paddle.height / 2, Math.min(H - paddle.height / 2, y));
    if (mode === 'online' && role === 'guest') state.rightY = localY;
    else state.leftY = localY;
  }
  canvas.addEventListener('pointerdown', (event) => { touchActive = true; canvas.setPointerCapture(event.pointerId); mapPointer(event); });
  canvas.addEventListener('pointermove', (event) => { if (event.pointerType === 'mouse' || touchActive) mapPointer(event); });
  canvas.addEventListener('pointerup', () => { touchActive = false; });
  window.addEventListener('keydown', (event) => {
    if (['ArrowUp', 'ArrowDown', ' '].includes(event.key)) event.preventDefault();
    keys.add(event.key);
    if (event.key === ' ' && !running && !gameOver) startGame();
  });
  window.addEventListener('keyup', (event) => keys.delete(event.key));

  function startGame() {
    if (mode === 'online' && (!channel || channel.readyState !== 'open')) {
      setOverlay('Waiting for player', 'Connect to your friend before starting.', 'WAITING');
      return;
    }
    if (gameOver) resetMatch();
    running = true;
    $('#gameOverlay').classList.add('hidden');
    if (mode === 'online' && role === 'host') channel.send(JSON.stringify({ type: 'start' }));
  }
  $('#startButton').addEventListener('click', startGame);
  $('#restartButton').addEventListener('click', () => {
    if (mode === 'online') {
      if (role === 'guest' && channel?.readyState === 'open') {
        channel.send(JSON.stringify({ type: 'restart-request' }));
        setStatus('Restart requested', true, true);
        return;
      }
      if (role === 'host' && channel?.readyState === 'open') {
        resetMatch(); running = false;
        setOverlay('Ready?', 'Waiting for both players.', 'START GAME');
        channel.send(JSON.stringify({ type: 'reset' }));
        return;
      }
    }
    resetMatch(); running = false;
    setOverlay('Ready?', 'Move your mouse or use ↑ and ↓ to play.');
  });

  $('#localMode').addEventListener('click', () => switchMode('local'));
  $('#onlineMode').addEventListener('click', () => switchMode('online'));
  function switchMode(next) {
    mode = next;
    running = false;
    gameOver = false;
    resetMatch();

    $('#localMode').classList.toggle('active', next === 'local');
    $('#onlineMode').classList.toggle('active', next === 'online');
    $('#localMode').setAttribute('aria-pressed', String(next === 'local'));
    $('#onlineMode').setAttribute('aria-pressed', String(next === 'online'));
    $('#onlinePanel').classList.toggle('hidden', next !== 'online');
    $('#opponentName').textContent = next === 'online' ? (role === 'host' ? 'FRIEND' : 'HOST') : 'CPU';

    if (next === 'local') {
      disconnect();
      role = 'host';
      setStatus('Ready to play');
      setOverlay('Ready?', 'Move your mouse or use ↑ and ↓ to play.');
    } else {
      setStatus('Create or join a room', false, true);
      setOverlay('Online mode', 'Create or join a room to play a friend.', 'GOT IT');
    }
  }

  const config = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
  function setSetupBusy(busy) {
    setupInProgress = busy;
    ['createRoom', 'joinRoom', 'connectAnswer'].forEach((id) => { $('#' + id).disabled = busy; });
  }
  function createPeer() {
    disconnect(false);
    pc = new RTCPeerConnection(config);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setStatus('Friend connected', true);
        $('#opponentName').textContent = role === 'host' ? 'FRIEND' : 'HOST';
      }
      if (['failed', 'disconnected', 'closed'].includes(pc.connectionState)) {
        running = false;
        setStatus('Connection lost', false, true);
      }
    };
    pc.ondatachannel = (event) => { channel = event.channel; attachChannel(); };
    return pc;
  }
  function attachChannel() {
    channel.onopen = () => {
      setStatus('Friend connected', true);
      setOverlay(role === 'host' ? 'You’re connected!' : 'Connected to host', 'Start the match whenever you’re ready.', role === 'host' ? 'START MATCH' : 'WAITING');
      $('#opponentName').textContent = role === 'host' ? 'FRIEND' : 'HOST';
    };
    channel.onclose = () => {
      running = false;
      setStatus('Friend disconnected', false, true);
      setOverlay('Connection lost', 'Your friend has disconnected.', 'OK');
    };
    channel.onmessage = ({ data }) => {
      let msg;
      try {
        msg = JSON.parse(data);
        if (!msg || typeof msg.type !== 'string') return;
      } catch { return; }

      if (role === 'host' && msg.type === 'paddle' && Number.isFinite(msg.y)) remoteY = msg.y;
      if (role === 'host' && msg.type === 'restart-request') {
        resetMatch(); running = false;
        channel.send(JSON.stringify({ type: 'reset' }));
        setOverlay('Restarted', 'Waiting for both players.', 'START GAME');
      }

      if (role === 'guest' && msg.type === 'state') {
        if (Number.isFinite(msg.ballX) && Number.isFinite(msg.ballY)) { ball.x = msg.ballX; ball.y = msg.ballY; }
        if (Number.isFinite(msg.leftY)) state.leftY = msg.leftY;
        state.rightY = localY;
        if (Number.isFinite(msg.leftScore) && Number.isFinite(msg.rightScore)) {
          state.leftScore = msg.leftScore;
          state.rightScore = msg.rightScore;
          updateScore();
        }
      }
      if (role === 'guest' && msg.type === 'gameover') {
        state.leftScore = msg.leftScore;
        state.rightScore = msg.rightScore;
        updateScore();
        gameOver = true;
        running = false;
        setOverlay(state.rightScore >= 7 ? 'You win!' : 'Match over', 'The match is over.', 'PLAY AGAIN');
      }
      if (role === 'guest' && msg.type === 'start') { running = true; gameOver = false; $('#gameOverlay').classList.add('hidden'); }
      if (role === 'guest' && msg.type === 'reset') { resetMatch(); running = false; setOverlay('Ready?', 'Waiting for the host to start.', 'WAITING'); }
    };
  }
  async function waitForIce() {
    if (!pc || pc.iceGatheringState === 'complete') return;
    await new Promise((resolve) => {
      const timeout = setTimeout(resolve, 12000);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState === 'complete') { clearTimeout(timeout); resolve(); }
      });
    });
  }

  const codeBox = $('#connectionCode');
  $('#createRoom').addEventListener('click', async () => {
    if (setupInProgress) return;
    setSetupBusy(true);
    try {
      role = 'host';
      const connection = createPeer();
      channel = connection.createDataChannel('pong');
      attachChannel();
      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);
      setStatus('Preparing room code', false, true);
      await waitForIce();
      codeBox.value = JSON.stringify(connection.localDescription);
      setStatus('Room ready — send your code', false, true);
      $('#onlineNote').textContent = 'Send this offer code to your friend. They paste it here and click “Join Room”; then send their answer back for you to paste and connect.';
    } catch (error) {
      setStatus('Could not create room');
      $('#onlineNote').textContent = `Room setup failed: ${error.message}`;
    } finally { setSetupBusy(false); }
  });
  $('#joinRoom').addEventListener('click', async () => {
    if (setupInProgress) return;
    setSetupBusy(true);
    try {
      const offer = JSON.parse(codeBox.value.trim());
      if (offer?.type !== 'offer') throw new Error('Paste the host’s offer code first.');
      role = 'guest';
      $('#opponentName').textContent = 'HOST';
      const connection = createPeer();
      await connection.setRemoteDescription(offer);
      const answer = await connection.createAnswer();
      await connection.setLocalDescription(answer);
      setStatus('Preparing answer code', false, true);
      await waitForIce();
      codeBox.value = JSON.stringify(connection.localDescription);
      setStatus('Answer ready — send it to host', false, true);
      $('#onlineNote').textContent = 'Send this answer code to the host. Once they connect, your game will start when the host presses Start Match.';
    } catch (error) {
      setStatus('Invalid room code');
      $('#onlineNote').textContent = `Could not join: ${error.message}`;
    } finally { setSetupBusy(false); }
  });
  $('#connectAnswer').addEventListener('click', async () => {
    if (setupInProgress) return;
    setSetupBusy(true);
    try {
      const answer = JSON.parse(codeBox.value.trim());
      if (answer?.type !== 'answer') throw new Error('Paste your friend’s answer code first.');
      if (!pc || role !== 'host') throw new Error('Create a room first.');
      await pc.setRemoteDescription(answer);
      setStatus('Connecting to friend', false, true);
      $('#onlineNote').textContent = 'Connecting... The game will be ready when your friend joins.';
    } catch (error) {
      setStatus('Could not connect');
      $('#onlineNote').textContent = error.message;
    } finally { setSetupBusy(false); }
  });
  $('#copyCode').addEventListener('click', async () => {
    if (!codeBox.value) {
      $('#onlineNote').textContent = 'Create or join a room first to generate a connection code.';
      return;
    }
    try {
      await navigator.clipboard.writeText(codeBox.value);
      $('#copyCode').textContent = 'COPIED!';
      setTimeout(() => $('#copyCode').textContent = 'COPY CODE', 1500);
    } catch {
      codeBox.select();
      document.execCommand('copy');
      $('#onlineNote').textContent = 'Code copied.';
    }
  });
  function disconnect(closePeer = true) {
    if (channel) {
      channel.onopen = channel.onmessage = channel.onclose = null;
      channel.close();
    }
    if (closePeer && pc) pc.close();
    channel = null;
    pc = null;
    remoteY = H / 2;
  }
})();
