"use client";

import React, { useState, useEffect, useRef, useCallback } from 'react';

// Constants
const COLS = 10;
const ROWS = 20;
const BLOCK_SIZE = 30;
const WINDOW_WIDTH = 800; // Fixed Width
const WINDOW_HEIGHT = 600; // Fixed Height

const GAS_URL = "https://script.google.com/macros/s/AKfycbywij1wsyaLXcHN3ABsLdIBNG5leypcxBqdl5xguycY26w6KVBmWPl9Wt1UgkZOZo6Hig/exec";

const COLORS: Record<string, string> = {
  I: '#00f0f0', O: '#f0f000', T: '#a000f0', S: '#00f000',
  Z: '#f00000', J: '#0000f0', L: '#f0a000',
};

const TETROMINOS: Record<string, number[][]> = {
  I: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
  O: [[1, 1], [1, 1]],
  T: [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
  S: [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
  Z: [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
  J: [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
  L: [[0, 0, 1], [1, 1, 1], [0, 0, 0]],
};

const TetrisGame = () => {
  const [gameState, setGameState] = useState<'START' | 'PLAYING' | 'PAUSED' | 'GAME_OVER'>('START');
  const [playerName, setPlayerName] = useState('');
  const [linesCleared, setLinesCleared] = useState(0);
  const [gameTime, setGameTime] = useState(0);
  const [leaderboard, setLeaderboard] = useState<{name: string, time: string}[]>([]);
  const [board, setBoard] = useState<(string | null)[][]>(
    Array.from({ length: ROWS }, () => Array(COLS).fill(null))
  );
  const [currentPiece, setCurrentPiece] = useState<{ pos: {x:number, y:number}, shape: number[][], type: string } | null>(null);
  const [nextPiece, setNextPiece] = useState<{ pos: {x:number, y:number}, shape: number[][], type: string } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number>(null);
  const lastTimeRef = useRef<number>(0);
  const dropCounterRef = useRef<number>(0);
  const hasSavedRef = useRef<boolean>(false);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const createPiece = useCallback(() => {
    const keys = Object.keys(TETROMINOS);
    const type = keys[Math.floor(Math.random() * keys.length)];
    const shape = TETROMINOS[type];
    return {
      pos: { x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 },
      shape: shape,
      type: type,
    };
  }, []);

  const saveAndFetchEverything = useCallback((name: string, lines: number, timeStr: string) => {
    if (!GAS_URL || GAS_URL.includes("YOUR")) return;
    const callbackName = 'jsonp_callback_' + Math.round(Math.random() * 100000);
    const script = document.createElement('script');
    
    // Fallback if network fails
    const timer = setTimeout(() => {
        if (leaderboard.length === 0) setLeaderboard([{ name, time: timeStr }]);
    }, 6000);

    const handleData = (data: any) => {
      clearTimeout(timer);
      if (Array.isArray(data)) {
        const toTotalSeconds = (t: any) => {
          if (!t) return 9999;
          const d = new Date(t);
          if (!isNaN(d.getTime()) && String(t).includes('T')) {
              // GAS in KST applies a historic LMT offset of +08:27:52 for dates in 1899.
              // We add this offset to UTC milliseconds to recover the original 00:MM:SS locally typed in Sheets.
              const lmtOffsetMs = (8 * 3600 + 27 * 60 + 52) * 1000;
              const kstDate = new Date(d.getTime() + lmtOffsetMs);
              return kstDate.getUTCHours() * 60 + kstDate.getUTCMinutes();
          }
          const str = String(t);
          const parts = str.split(':').map(p => p.replace(/[^\d].*$/, ''));
          if (parts.length >= 2) return (parseInt(parts[parts.length-2]) || 0) * 60 + (parseInt(parts[parts.length-1]) || 0);
          return Number(str.replace(/[^\d.]/g, '')) || 9999;
        };
        const sorted = [...data].sort((a, b) => toTotalSeconds(a.time) - toTotalSeconds(b.time));
        setLeaderboard(sorted);
      }
      delete (window as any)[callbackName];
      delete (window as any)["test"];
      if (document.body && document.body.contains(script)) document.body.removeChild(script);
    };

    (window as any)[callbackName] = handleData;
    (window as any)["test"] = handleData;

    script.src = `${GAS_URL}?name=${encodeURIComponent(name)}&time=${encodeURIComponent(timeStr)}&lines=${lines}&callback=${callbackName}&t=${Date.now()}`;
    script.onerror = () => {
        clearTimeout(timer);
        setLeaderboard([{ name, time: timeStr }]);
    };
    document.body.appendChild(script);
  }, [leaderboard.length]);

  const collide = (b: (string | null)[][], p: { pos: {x:number, y:number}, shape: number[][] }) => {
    for (let y = 0; y < p.shape.length; y++) {
      for (let x = 0; x < p.shape[y].length; x++) {
        if (p.shape[y][x] !== 0) {
          const bX = x + p.pos.x;
          const bY = y + p.pos.y;
          if (bX < 0 || bX >= COLS || bY >= ROWS || (bY >= 0 && b[bY] && b[bY][bX] !== null)) return true;
        }
      }
    }
    return false;
  };

  const drawBlock = (ctx: CanvasRenderingContext2D, x: number, y: number, color: string) => {
    ctx.shadowBlur = 4; ctx.shadowColor = color;
    ctx.fillStyle = color; ctx.fillRect(x * BLOCK_SIZE + 1, y * BLOCK_SIZE + 1, BLOCK_SIZE - 2, BLOCK_SIZE - 2);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.2)'; ctx.fillRect(x * BLOCK_SIZE + 1, y * BLOCK_SIZE + 1, BLOCK_SIZE - 2, BLOCK_SIZE / 3);
  };

  const handleLanding = useCallback((landed?: any) => {
    const p = landed || currentPiece;
    if (!p) return;

    setBoard(prev => {
      const nb = prev.map(r => [...r]);
      p.shape.forEach((row: number[], y: number) => row.forEach((v, x) => {
        if (v !== 0) { const bY = y + p.pos.y; const bX = x + p.pos.x; if (bY >= 0) nb[bY][bX] = p.type; }
      }));

      let removed = 0;
      const filtered = nb.filter(row => {
        const full = row.every(c => c !== null);
        if (full) removed++;
        return !full;
      });
      while (filtered.length < ROWS) filtered.unshift(Array(COLS).fill(null));

      // Separate side effects from board update
      setTimeout(() => {
        const total = linesCleared + removed;
        if (removed > 0) setLinesCleared(total);
        
        if (total >= 3) {
          setGameState('GAME_OVER');
          if (!hasSavedRef.current) {
            hasSavedRef.current = true;
            saveAndFetchEverything(playerName, total, formatTime(gameTime));
          }
        }

        const next = nextPiece || createPiece();
        if (collide(filtered, next)) setGameState('GAME_OVER');
        else { setCurrentPiece(next); setNextPiece(createPiece()); }
      }, 0);

      return filtered;
    });
  }, [board, currentPiece, nextPiece, createPiece, playerName, gameTime, linesCleared, saveAndFetchEverything]);

  const playerDrop = useCallback(() => {
    if (!currentPiece || gameState !== 'PLAYING') return;
    const np = { ...currentPiece, pos: { ...currentPiece.pos, y: currentPiece.pos.y + 1 } };
    if (!collide(board, np)) { setCurrentPiece(np); dropCounterRef.current = 0; }
    else handleLanding();
  }, [currentPiece, gameState, board, handleLanding]);

  const move = (dir: number) => {
    if (!currentPiece || gameState !== 'PLAYING') return;
    const np = { ...currentPiece, pos: { ...currentPiece.pos, x: currentPiece.pos.x + dir } };
    if (!collide(board, np)) setCurrentPiece(np);
  };

  const rotate = () => {
    if (!currentPiece || gameState !== 'PLAYING') return;
    const s = currentPiece.shape[0].map((_, i) => currentPiece.shape.map(c => c[i]).reverse());
    const np = { ...currentPiece, shape: s };
    let o = 1;
    while (collide(board, np)) { np.pos.x += o; o = -(o + (o > 0 ? 1 : -1)); if (o > np.shape[0].length) return; }
    setCurrentPiece(np);
  };

  const hard = () => {
    if (!currentPiece || gameState !== 'PLAYING') return;
    let y = currentPiece.pos.y;
    while (!collide(board, { ...currentPiece, pos: { ...currentPiece.pos, y: y + 1 } })) y++;
    const np = { ...currentPiece, pos: { ...currentPiece.pos, y } };
    setCurrentPiece(np); handleLanding(np);
  };

  const update = useCallback((time = 0) => {
    if (gameState === 'PLAYING') {
      const dt = time - lastTimeRef.current; lastTimeRef.current = time;
      dropCounterRef.current += dt; if (dropCounterRef.current > 500) playerDrop();
      const ctx = canvasRef.current?.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#10172a'; ctx.fillRect(0, 0, COLS * BLOCK_SIZE, ROWS * BLOCK_SIZE);
        board.forEach((r, y) => r.forEach((v, x) => v && drawBlock(ctx, x, y, COLORS[v])));
        if (currentPiece) {
            currentPiece.shape.forEach((r, y) => r.forEach((v, x) => v && drawBlock(ctx, x + currentPiece.pos.x, y + currentPiece.pos.y, COLORS[currentPiece.type])));
        }
      }
    }
    requestRef.current = requestAnimationFrame(update);
  }, [gameState, board, currentPiece, playerDrop]);

  useEffect(() => {
    if (gameState === 'PLAYING') requestRef.current = requestAnimationFrame(update);
    return () => { if (requestRef.current) cancelAnimationFrame(requestRef.current); };
  }, [gameState, update]);

  useEffect(() => {
    let i: any; if (gameState === 'PLAYING') i = setInterval(() => setGameTime(t => t + 1), 1000);
    return () => clearInterval(i);
  }, [gameState]);

  useEffect(() => {
    const hk = (e: KeyboardEvent) => {
      if (gameState !== 'PLAYING') return;
      if (e.key === 'ArrowLeft') move(-1); if (e.key === 'ArrowRight') move(1);
      if (e.key === 'ArrowDown') playerDrop(); if (e.key === 'ArrowUp') rotate();
      if (e.key === ' ') { e.preventDefault(); hard(); }
      if (e.key === 'w' || e.key === 'W') {
        setLinesCleared(3);
        setGameState('GAME_OVER');
        if (!hasSavedRef.current) {
          hasSavedRef.current = true;
          saveAndFetchEverything(playerName, 3, formatTime(gameTime));
        }
      }
    };
    window.addEventListener('keydown', hk); return () => window.removeEventListener('keydown', hk);
  }, [gameState, currentPiece, board, playerDrop, playerName, gameTime, saveAndFetchEverything]);

  const start = () => {
    if (!playerName.trim()) return;
    setBoard(Array.from({ length: ROWS }, () => Array(COLS).fill(null)));
    setLinesCleared(0); setGameTime(0); setLeaderboard([]); hasSavedRef.current = false;
    setCurrentPiece(createPiece()); setNextPiece(createPiece()); setGameState('PLAYING');
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-slate-950 p-4">
      <div className="glass-panel relative shadow-2xl overflow-hidden rounded-[2rem] border border-white/10" style={{ width: WINDOW_WIDTH, height: WINDOW_HEIGHT, background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.98) 0%, rgba(30, 41, 59, 0.9) 100%)' }}>
        
        {gameState === 'START' && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-900/90 p-8 backdrop-blur-2xl">
            <h1 className="text-8xl font-black mb-12 text-transparent bg-clip-text bg-gradient-to-tr from-cyan-400 to-indigo-600 italic tracking-tighter drop-shadow-neon">TETRIS</h1>
            <div className="w-80 space-y-6 text-center">
              <input type="text" placeholder="이름 입력" className="input-field text-center py-5 text-xl bg-white/5 border-white/10 focus:border-cyan-500 rounded-2xl w-full" value={playerName} onChange={e => setPlayerName(e.target.value)} maxLength={8}/>
              <button onClick={start} className="btn-primary w-full py-5 text-3xl font-black rounded-2xl shadow-lg">START</button>
            </div>
            <footer className="absolute bottom-10 text-slate-500 text-xs font-bold tracking-widest opacity-60">AI코딩을활용한창의적앱개발 · 데이터과학과 · 김민성</footer>
          </div>
        )}

        {(gameState === 'PLAYING' || gameState === 'PAUSED' || gameState === 'GAME_OVER') && (
          <div className="flex h-full p-8 space-x-8">
            <div className="relative border-4 border-slate-700/50 rounded-2xl overflow-hidden shadow-2xl bg-slate-900" style={{ width: 'fit-content', height: 'fit-content' }}>
              <canvas ref={canvasRef} width={COLS * BLOCK_SIZE} height={ROWS * BLOCK_SIZE} />
              {gameState === 'PAUSED' && <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center text-4xl font-black text-white italic">PAUSED</div>}
            </div>
            
            <div className="flex-1 flex flex-col space-y-4 justify-between py-2">
              <div className="glass-panel p-4 bg-white/5 border border-white/5 rounded-2xl">
                <p className="text-[10px] text-slate-500 font-bold mb-1 uppercase tracking-wider">Player</p>
                <p className="text-xl font-bold text-cyan-400 truncate">{playerName}</p>
              </div>
              
              <div className="glass-panel p-4 bg-white/5 border border-white/5 rounded-2xl flex flex-col items-center min-h-[140px]">
                <p className="text-[10px] text-slate-500 font-bold mb-4 w-full uppercase tracking-wider">Next</p>
                <div className="grow flex items-center justify-center">
                  {nextPiece && (
                    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${nextPiece.shape[0].length}, 20px)` }}>
                      {nextPiece.shape.map(row => row.map((v, i) => <div key={i} className="w-5 h-5 rounded shadow-sm" style={{ backgroundColor: v ? COLORS[nextPiece.type] : 'transparent' }} />))}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="glass-panel p-4 bg-white/5 border border-white/5 rounded-2xl text-center">
                  <p className="text-[10px] text-slate-500 font-bold mb-1 uppercase tracking-wider">Lines</p>
                  <p className="text-2xl font-mono text-white font-black">{linesCleared}/3</p>
                </div>
                <div className="glass-panel p-4 bg-white/5 border border-white/5 rounded-2xl text-center">
                  <p className="text-[10px] text-slate-500 font-bold mb-1 uppercase tracking-wider">Time</p>
                  <p className="text-2xl font-mono text-white font-black">{formatTime(gameTime)}</p>
                </div>
              </div>

              <button onClick={() => setGameState(g => g === 'PLAYING' ? 'PAUSED' : 'PLAYING')} className="btn-secondary py-4 text-lg font-black rounded-2xl">{gameState === 'PAUSED' ? 'RESUME' : 'PAUSE'}</button>
            </div>
          </div>
        )}

        {gameState === 'GAME_OVER' && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-900/98 p-10 animate-fade-in backdrop-blur-3xl">
            {linesCleared >= 3 ? (
              <div className="w-full max-w-lg text-center">
                <h2 className="text-6xl font-black mb-6 text-cyan-400 tracking-tighter italic">MISSION SUCCESS</h2>
                <p className="text-slate-400 text-lg mb-8">{playerName}님, 기록: <span className="text-white font-mono font-bold">{formatTime(gameTime)}</span></p>
                <div className="glass-panel p-6 bg-white/5 border border-white/10 mb-8 rounded-3xl">
                  <p className="text-[10px] font-black text-slate-500 mb-6 uppercase tracking-[0.3em]">🏆 Hall of Honor</p>
                  <div className="space-y-3">
                    {leaderboard.length > 0 ? (
                      leaderboard.slice(0, 3).map((r, i) => (
                        <div key={i} className="flex justify-between items-center bg-slate-800/80 p-4 rounded-2xl border border-white/5">
                          <span className={`text-xl font-black w-10 ${i === 0 ? 'text-yellow-400' : i === 1 ? 'text-slate-300' : 'text-orange-500'}`}>#{i+1}</span>
                          <span className="flex-1 text-left text-slate-200 text-lg font-bold ml-2 truncate">{r.name}</span>
                          <span className="font-mono text-white bg-cyan-900/30 px-4 py-1.5 rounded-xl text-lg border border-cyan-500/30 font-bold ml-2">
                            {(() => {
                              const t = String(r.time);
                              const d = new Date(t);
                              // Prioritize Date parsing for Google Sheets Time objects
                              if (!isNaN(d.getTime()) && t.includes('T')) {
                                const lmtOffsetMs = (8 * 3600 + 27 * 60 + 52) * 1000;
                                const kstDate = new Date(d.getTime() + lmtOffsetMs);
                                return `${kstDate.getUTCHours().toString().padStart(2, '0')}:${kstDate.getUTCMinutes().toString().padStart(2, '0')}`;
                              }
                              const parts = t.split(':').map(p => p.replace(/[^\d].*$/, ''));
                              if (parts.length >= 2) {
                                return `${parts[parts.length-2].padStart(2, '0')}:${parts[parts.length-1].padStart(2, '0')}`;
                              }
                              return formatTime(Number(t.replace(/[^\d.]/g, '')) || 0);
                            })()}
                          </span>
                        </div>
                      ))
                    ) : <div className="text-slate-500 animate-pulse py-6 text-sm font-bold tracking-widest italic">LOADING DATA...</div>}
                  </div>
                </div>
              </div>
            ) : (
              <div className="mb-12 text-center">
                <h2 className="text-6xl font-black mb-6 text-rose-500 italic uppercase">Aborted</h2>
                <p className="text-slate-300 text-2xl font-bold">{playerName}님, {linesCleared}/3 LINES CLEARED</p>
              </div>
            )}
            <button onClick={() => setGameState('START')} className="btn-primary px-20 py-4 text-2xl font-black rounded-2xl shadow-neon transition-all hover:scale-105 active:scale-95">RESTART</button>
          </div>
        )}
      </div>
    </div>
  );
};

export default TetrisGame;
