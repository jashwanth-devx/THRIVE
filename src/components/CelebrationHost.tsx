import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

const COLORS = ['#a1a1aa', '#d4d4d8', '#e4e4e7', '#a1a1aa', '#d4d4d8', '#d4d4d8'];

interface Piece {
  id: number;
  x: number;
  delay: number;
  duration: number;
  color: string;
  size: number;
  drift: number;
  rotate: number;
  round: boolean;
}

export function celebrate(): void {
  window.dispatchEvent(new CustomEvent('thrive:celebrate'));
}

/** Small, lightweight confetti burst for meaningful milestones. Never used for routine money actions. */
export function CelebrationHost() {
  const reduced = useReducedMotion();
  const [pieces, setPieces] = useState<Piece[]>([]);

  useEffect(() => {
    let timer: number | undefined;
    const onCelebrate = () => {
      if (reduced) return;
      const burst: Piece[] = Array.from({ length: 38 }).map((_, i) => ({
        id: Date.now() + i,
        x: 8 + Math.random() * 84,
        delay: Math.random() * 0.18,
        duration: 1.5 + Math.random() * 1.1,
        color: COLORS[i % COLORS.length],
        size: 5 + Math.random() * 6,
        drift: (Math.random() - 0.5) * 180,
        rotate: Math.random() * 540 - 270,
        round: Math.random() > 0.55,
      }));
      setPieces(burst);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setPieces([]), 3000);
    };
    window.addEventListener('thrive:celebrate', onCelebrate);
    return () => {
      window.removeEventListener('thrive:celebrate', onCelebrate);
      window.clearTimeout(timer);
    };
  }, [reduced]);

  if (reduced) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[130] overflow-hidden" aria-hidden="true">
      <AnimatePresence>
        {pieces.map((p) => (
          <motion.span
            key={p.id}
            initial={{ x: `${p.x}vw`, y: '-5vh', opacity: 1, rotate: 0 }}
            animate={{ x: `calc(${p.x}vw + ${p.drift}px)`, y: '108vh', opacity: [1, 1, 0.2], rotate: p.rotate }}
            exit={{ opacity: 0 }}
            transition={{ duration: p.duration, delay: p.delay, ease: [0.16, 0.7, 0.5, 1] }}
            className="absolute left-0 top-0"
            style={{ width: p.size, height: p.round ? p.size : p.size * 1.7, background: p.color, borderRadius: p.round ? '999px' : '2px' }}
          />
        ))}
      </AnimatePresence>
    </div>
  );
}
