import React, { useEffect, useRef, useState } from 'react';
import './spaceInvaders.css';

interface Bullet {
  x: number;
  y: number;
  w: number;
  h: number;
  vy: number;
}
interface EnemyBullet {
  x: number;
  y: number;
  w: number;
  h: number;
  vy: number;
}
interface Enemy {
  x: number;
  y: number;
  w: number;
  h: number;
  row: number;
  col: number;
  alive: boolean;
  value: number;
}
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}
interface Player {
  x: number;
  y: number;
  w: number;
  h: number;
  speed: number;
  cooldown: number;
}

interface GameState {
  score: number;
  lives: number;
  level: number;
  player: Player;
  bullets: Bullet[];
  enemyBullets: EnemyBullet[];
  enemies: Enemy[];
  explosionParticles: Particle[];
  enemyDir: number;
  enemySpeed: number;
  enemyDescend: boolean;
  enemyBounds: { left: number; right: number };
  enemyShootTimer: number;
  waveCleared: boolean;
  gameOver: boolean;
}

const WIDTH = 720;
const HEIGHT = 640;

type GamePhase = 'idle' | 'playing' | 'paused' | 'gameover';

export function SpaceInvaders() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [gamePhase, setGamePhase] = useState<GamePhase>('idle');
  const [playerName, setPlayerName] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [loadingScores, setLoadingScores] = useState(false);
  const [scores, setScores] = useState<
    {
      id: number;
      player: string;
      score: number;
      level: number;
      created_at: string;
    }[]
  >([]);

  const stateRef = useRef<GameState | null>(null);
  const gamePhaseRef = useRef<GamePhase>('idle');

  // keep ref in sync
  useEffect(() => {
    gamePhaseRef.current = gamePhase;
  }, [gamePhase]);

  // Keys
  const keys = useRef<Record<string, boolean>>({});

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      keys.current[e.key.toLowerCase()] = true;
      if (e.key === 'p' || e.key === 'P') {
        if (gamePhaseRef.current === 'playing') setGamePhase('paused');
        else if (gamePhaseRef.current === 'paused') setGamePhase('playing');
      }
      if (e.key === 'Enter') {
        if (gamePhaseRef.current === 'paused') {
          // Explicitly resume without risking a restart
          setGamePhase('playing');
          return;
        }
        if (gamePhaseRef.current !== 'playing') {
          // Trigger overlay CTA (Start / Restart)
          handleOverlayAction();
          return; // prevent also shooting on Enter if later bound
        }
      }
      if (
        (e.key === ' ' || e.key === 'ArrowUp') &&
        gamePhaseRef.current === 'playing'
      ) {
        attemptShoot();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.current[e.key.toLowerCase()] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  function initGame(resetAll = true) {
    const base: GameState = {
      score: resetAll ? 0 : stateRef.current!.score,
      lives: resetAll ? 3 : stateRef.current!.lives,
      level: resetAll ? 1 : stateRef.current!.level + (resetAll ? 0 : 1),
      player: {
        x: WIDTH / 2,
        y: HEIGHT - 60,
        w: 48,
        h: 24,
        speed: 420,
        cooldown: 0,
      },
      bullets: [],
      enemyBullets: [],
      enemies: [],
      explosionParticles: [],
      enemyDir: 1,
      enemySpeed: 30,
      enemyDescend: false,
      enemyBounds: { left: Infinity, right: -Infinity },
      enemyShootTimer: 0,
      waveCleared: false,
      gameOver: false,
    };
    spawnEnemies(base);
    stateRef.current = base;
    setState(structuredClone(base));
  }

  function spawnEnemies(s: GameState) {
    // Draw the word "ECM" using enemies laid out in a 5-row letter matrix.
    // Patterns use '#' as a filled cell and '.' as empty.
    const patterns = [
      // E
      ['#####', '#....', '####.', '#....', '#####'],
      // C
      ['.####', '#....', '#....', '#....', '.####'],
      // M
      ['#...#', '##.##', '#.#.#', '#...#', '#...#'],
    ];

    const letterSpacingCols = 2; // blank columns between letters
    const cellW = 24; // matches previous gapX so existing movement feels similar
    const cellH = 21; // matches previous gapY
    const enemyW = 18;
    const enemyH = 13;
    const startY = 40;

    // Compute total width (in columns) to center the word
    const totalCols =
      patterns.reduce((acc, p) => acc + p[0].length, 0) +
      letterSpacingCols * (patterns.length - 1);
    const totalWidth = totalCols * cellW;
    const startX = (WIDTH - totalWidth) / 2;

    let currentCol = 0; // global column index across all letters
    const rows = patterns[0].length; // 5

    patterns.forEach((letterPattern, letterIndex) => {
      const letterWidth = letterPattern[0].length;
      for (let r = 0; r < letterPattern.length; r++) {
        const rowStr = letterPattern[r];
        for (let c = 0; c < rowStr.length; c++) {
          if (rowStr[c] === '#') {
            const absoluteCol = currentCol + c;
            s.enemies.push({
              x: startX + absoluteCol * cellW,
              y: startY + r * cellH,
              w: enemyW,
              h: enemyH,
              row: r,
              col: absoluteCol,
              alive: true,
              value: (rows - r) * 10, // keep scoring similar (top rows worth more)
            });
          }
        }
      }
      // Advance the global column counter past this letter + spacing (except after last)
      currentCol += letterWidth;
      if (letterIndex < patterns.length - 1) currentCol += letterSpacingCols;
    });

    recalcBounds(s);
    const levelFactor = 1 + (s.level - 1) * 0.25;
    s.enemySpeed = 30 * levelFactor;
  }

  function recalcBounds(s: GameState) {
    let left = Infinity,
      right = -Infinity;
    for (const e of s.enemies) {
      if (!e.alive) continue;
      if (e.x < left) left = e.x;
      if (e.x + e.w > right) right = e.x + e.w;
    }
    s.enemyBounds.left = left;
    s.enemyBounds.right = right;
  }

  function attemptShoot() {
    const s = stateRef.current;
    if (!s) return;
    const p = s.player;
    if (p.cooldown <= 0) {
      s.bullets.push({ x: p.x, y: p.y - p.h / 2, w: 4, h: 12, vy: -600 });
      p.cooldown = 280;
    }
  }

  function enemyShoot(s: GameState) {
    const columns: Record<number, Enemy> = {};
    s.enemies.forEach((e) => {
      if (e.alive && (!columns[e.col] || columns[e.col].row < e.row))
        columns[e.col] = e;
    });
    const shooters = Object.values(columns);
    if (!shooters.length) return;
    const shooter = shooters[Math.floor(Math.random() * shooters.length)];
    s.enemyBullets.push({
      x: shooter.x + shooter.w / 2 - 2,
      y: shooter.y + shooter.h,
      w: 4,
      h: 12,
      vy: 280 + Math.random() * 80,
    });
  }

  function rectsOverlap(a: any, b: any) {
    return (
      a.x < b.x + b.w &&
      a.x + (a.w || 0) > b.x &&
      a.y < b.y + b.h &&
      a.y + (a.h || 0) > b.y
    );
  }
  function spawnExplosion(
    s: GameState,
    x: number,
    y: number,
    color = '#ffdd55',
  ) {
    for (let i = 0; i < 8; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = 60 + Math.random() * 90;
      s.explosionParticles.push({
        x,
        y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        life: 0.5 + Math.random() * 0.3,
        color,
      });
    }
  }

  function loseLifeOrGame(s: GameState) {
    if (s.gameOver) return;
    s.lives -= 1;
    if (s.lives <= 0) {
      s.gameOver = true;
      setGamePhase('gameover');
    } else {
      s.enemyBullets.length = 0;
      s.bullets.length = 0;
      s.player.x = WIDTH / 2;
    }
  }

  function nextLevel(s: GameState) {
    initGame(false);
  }

  // Update loop (logic)
  useEffect(() => {
    let last = 0;
    let accum = 0;
    const FIXED = 1000 / 60;
    function step(ts: number) {
      if (!stateRef.current) {
        requestAnimationFrame(step);
        return;
      }
      requestAnimationFrame(step);
      if (gamePhaseRef.current !== 'playing') return;
      if (!last) last = ts;
      const dt = ts - last;
      last = ts;
      accum += dt;
      while (accum >= FIXED) {
        logic(FIXED / 1000);
        accum -= FIXED;
      }
      renderFrame();
    }
    requestAnimationFrame(step);
  }, []);

  function logic(dt: number) {
    const s = stateRef.current!;
    const p = s.player;
    let dir = 0;
    if (keys.current['arrowleft'] || keys.current['a']) dir -= 1;
    if (keys.current['arrowright'] || keys.current['d']) dir += 1;
    p.x += dir * p.speed * dt;
    p.x = Math.max(p.w / 2, Math.min(WIDTH - p.w / 2, p.x));
    p.cooldown -= dt * 1000;

    for (const b of s.bullets) b.y += b.vy * dt;
    s.bullets = s.bullets.filter((b) => b.y + b.h > 0);

    for (const eb of s.enemyBullets) eb.y += eb.vy * dt;
    s.enemyBullets = s.enemyBullets.filter((eb) => eb.y < HEIGHT + 40);

    const edgeHit =
      (s.enemyBounds.left <= 20 && s.enemyDir < 0) ||
      (s.enemyBounds.right >= WIDTH - 20 && s.enemyDir > 0);
    if (edgeHit) {
      s.enemyDir *= -1;
      s.enemyDescend = true;
    }

    const moveAmt = s.enemyDir * s.enemySpeed * dt;
    let minY = 0;
    for (const e of s.enemies) {
      if (!e.alive) continue;
      e.x += moveAmt;
      if (s.enemyDescend) e.y += 24;
      if (e.y > minY) minY = e.y;
    }
    s.enemyDescend = false;
    recalcBounds(s);
    if (minY + 26 >= s.player.y - 10) loseLifeOrGame(s);

    s.enemyShootTimer -= dt;
    if (s.enemyShootTimer <= 0) {
      enemyShoot(s);
      const aliveCount = s.enemies.filter((e) => e.alive).length;
      const base = Math.max(0.4, aliveCount / 40);
      s.enemyShootTimer =
        (Math.random() * 0.6 + base) / (1 + (s.level - 1) * 0.2);
    }

    for (const b of s.bullets) {
      for (const e of s.enemies) {
        if (!e.alive) continue;
        if (rectsOverlap(b, e)) {
          e.alive = false;
          b.y = -9999;
          spawnExplosion(s, e.x + e.w / 2, e.y + e.h / 2);
          s.score += e.value;
          break;
        }
      }
    }

    for (const eb of s.enemyBullets) {
      if (
        rectsOverlap(eb, { x: p.x - p.w / 2, y: p.y - p.h / 2, w: p.w, h: p.h })
      ) {
        eb.y = HEIGHT + 999;
        spawnExplosion(s, p.x, p.y - 10, '#ff6262');
        loseLifeOrGame(s);
        break;
      }
    }

    for (const part of s.explosionParticles) {
      part.x += part.vx * dt;
      part.y += part.vy * dt;
      part.life -= dt;
    }
    s.explosionParticles = s.explosionParticles.filter((p) => p.life > 0);

    if (!s.gameOver && s.enemies.every((e) => !e.alive)) {
      s.waveCleared = true;
      nextLevel(s);
    }

    // Push shallow copy for React UI updates you might add later (not strictly needed for canvas only)
    setState(structuredClone(s));
  }

  function renderFrame() {
    const s = stateRef.current;
    if (!s) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    const p = s.player;
    if (!s.gameOver) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.fillStyle = '#6cf';
      ctx.beginPath();
      ctx.moveTo(-p.w / 2, p.h / 2);
      ctx.lineTo(0, -p.h / 2);
      ctx.lineTo(p.w / 2, p.h / 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#cfe9ff';
      ctx.fillRect(-6, 0, 12, 6);
      ctx.restore();
    }
    for (const e of s.enemies) {
      if (!e.alive) continue;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.fillStyle = '#e0e070';
      ctx.fillRect(0, 0, e.w, e.h);
      ctx.fillStyle = '#222';
      ctx.fillRect(3, 3, 4, 4);
      ctx.fillRect(e.w - 7, 3, 4, 4);
      ctx.restore();
    }
    ctx.fillStyle = '#fff';
    for (const b of s.bullets)
      ctx.fillRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
    ctx.fillStyle = '#ff6464';
    for (const eb of s.enemyBullets)
      ctx.fillRect(eb.x - eb.w / 2, eb.y - eb.h / 2, eb.w, eb.h);
    for (const part of s.explosionParticles) {
      ctx.globalAlpha = Math.max(0, part.life * 2);
      ctx.fillStyle = part.color;
      ctx.fillRect(part.x - 2, part.y - 2, 4, 4);
      ctx.globalAlpha = 1;
    }
  }

  function handleOverlayAction() {
    if (gamePhase === 'idle') {
      initGame(true);
      setGamePhase('playing');
    } else if (gamePhase === 'paused') {
      setGamePhase('playing');
    } else if (gamePhase === 'gameover') {
      initGame(true);
      setGamePhase('playing');
    }
  }

  // Scores API integration
  const API_BASE = (window as any)?.SCORES_API_URL || 'http://localhost:8000';

  async function saveCurrentScore() {
    if (!stateRef.current) return;
    const { score, level } = stateRef.current;
    if (!playerName.trim()) {
      setSaveMessage('Enter a player name');
      return;
    }
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await fetch(`${API_BASE}/scores`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ player: playerName.trim(), score, level }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setSaveMessage(`Saved score #${data.id}`);
    } catch (e: any) {
      setSaveMessage('Save failed: ' + (e?.message || 'unknown error'));
    } finally {
      setSaving(false);
    }
  }

  async function fetchTopScores() {
    setLoadingScores(true);
    setSaveMessage(null);
    try {
      const res = await fetch(`${API_BASE}/scores/top/10`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const list = await res.json();
      setScores(list);
    } catch (e: any) {
      setSaveMessage('Load failed: ' + (e?.message || 'unknown error'));
    } finally {
      setLoadingScores(false);
    }
  }

  // Derive overlay content
  let overlayText = '';
  let overlayButtonLabel = '';
  if (gamePhase === 'idle') {
    overlayText = 'Space Invaders';
    overlayButtonLabel = 'Start';
  } else if (gamePhase === 'paused') {
    overlayText = 'Paused';
    overlayButtonLabel = 'Resume';
  } else if (gamePhase === 'gameover') {
    overlayText = 'Game Over - Score: ' + (state?.score ?? 0);
    overlayButtonLabel = 'Restart';
  }

  return (
    <div className="game-shell">
      <div className="hud">
        <span>Score: {state?.score ?? 0}</span>
        <span>Lives: {state?.lives ?? 0}</span>
        <span>Level: {state?.level ?? 1}</span>
        {gamePhase === 'playing' || gamePhase === 'paused' ? (
          <button
            onClick={() =>
              setGamePhase(gamePhase === 'playing' ? 'paused' : 'playing')
            }
          >
            {gamePhase === 'playing' ? 'Pause' : 'Resume'}
          </button>
        ) : null}
      </div>
      {/* Top scores summary remains visible only when overlay open (moved inside overlay) */}
      {gamePhase !== 'playing' && overlayButtonLabel && (
        <div className="overlay">
          <div style={{ marginBottom: '12px', fontWeight: 600 }}>
            {overlayText}
          </div>
          <button onClick={handleOverlayAction} style={{ marginBottom: 16 }}>
            {overlayButtonLabel}
          </button>
          {(gamePhase === 'paused' || gamePhase === 'gameover') && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                alignItems: 'stretch',
                width: '100%',
                maxWidth: 420,
                font: '12px system-ui',
              }}
            >
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  style={{ padding: '4px 6px', flex: '1 1 140px' }}
                  type="text"
                  placeholder="Player name"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                />
                <button
                  onClick={saveCurrentScore}
                  disabled={!state || saving || !playerName.trim()}
                  title={
                    gamePhase !== 'gameover'
                      ? 'Pause to save progress'
                      : 'Save final score'
                  }
                  style={{ flex: '0 0 auto' }}
                >
                  {saving ? 'Saving…' : 'Save Score'}
                </button>
                <button
                  onClick={fetchTopScores}
                  disabled={loadingScores}
                  style={{ flex: '0 0 auto' }}
                >
                  {loadingScores ? 'Loading…' : 'Load Top 10'}
                </button>
              </div>
              {saveMessage && (
                <div style={{ minHeight: 18, color: '#ddd' }}>
                  {saveMessage}
                </div>
              )}
              {scores.length > 0 && (
                <div
                  style={{
                    background: 'rgba(0,0,0,0.35)',
                    padding: '6px 10px',
                    borderRadius: 6,
                    font: '11px system-ui',
                    color: '#eee',
                    width: '100%',
                  }}
                >
                  <strong style={{ display: 'block', marginBottom: 4 }}>
                    Top Scores
                  </strong>
                  <ol
                    style={{
                      margin: 0,
                      paddingLeft: 18,
                      maxHeight: 160,
                      overflowY: 'auto',
                    }}
                  >
                    {scores.map((s) => (
                      <li key={s.id} style={{ lineHeight: 1.25 }}>
                        {s.player}: {s.score} (L{s.level})
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} />
    </div>
  );
}
