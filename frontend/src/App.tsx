import { useEffect, useRef, useState } from 'react';
import './App.css';

function App() {
  const containerRef = useRef<HTMLHeadingElement | null>(null);
  const t1Ref = useRef<HTMLSpanElement | null>(null);
  const t2Ref = useRef<HTMLSpanElement | null>(null);
  const iRef = useRef<HTMLSpanElement | null>(null);
  const dotRef = useRef<HTMLSpanElement | null>(null);

  const [isRed, setIsRed] = useState(false);

  useEffect(() => {
    let animationFrameId: number;
    let startTime: number | null = null;

    // Animation timeline durations (in milliseconds)
    const RISE_DURATION = 500;
    const HOP1_DURATION = 750;
    const HOP2_DURATION = 550;
    const PAUSE_DURATION = 4000;
    const VANISH_DURATION = 300;
    const TOTAL_CYCLE =
      RISE_DURATION + HOP1_DURATION + HOP2_DURATION + PAUSE_DURATION + VANISH_DURATION;

    const lerp = (
  start: number,
  end: number,
  t: number
): number => start + (end - start) * t;

   const animate = (timestamp: number): void => {
      if (startTime === null) startTime = timestamp;
      const elapsed = (timestamp - startTime) % TOTAL_CYCLE;

      const container = containerRef.current;
      const t1 = t1Ref.current;
      const t2 = t2Ref.current;
      const iChar = iRef.current;
      const dot = dotRef.current;

      if (container && t1 && t2 && iChar && dot) {
        const cRect = container.getBoundingClientRect();
        const t1Rect = t1.getBoundingClientRect();
        const t2Rect = t2.getBoundingClientRect();
        const iRect = iChar.getBoundingClientRect();

        const dotSize = 9; // Matches standard dot size of text-5xl font-bold
        const halfDot = dotSize / 2;

        // Key coordinates relative to the h1 container
        const p1 = {
          x: t1Rect.left - cRect.left + t1Rect.width * 0.48 - halfDot,
          y: t1Rect.top - cRect.top + 6, // Inside top bar of first 'T'
        };
        const p2 = {
          x: t2Rect.left - cRect.left + t2Rect.width * 0.48 - halfDot,
          y: t2Rect.top - cRect.top - dotSize + 4, // Top surface of second 'T'
        };
        const p3 = {
          x: iRect.left - cRect.left + iRect.width * 0.5 - halfDot,
          y: iRect.top - cRect.top + 3, // Exact dot position above dotless 'ı'
        };

        let x: number;
        let y: number;
        let scale = 1;
        let opacity = 1;

        if (elapsed < RISE_DURATION) {
          // 1. Rise out of the first 'T' (solid white)
          const t = elapsed / RISE_DURATION;
          const easeOut = 1 - Math.pow(1 - t, 3);
          x = p1.x;
          y = lerp(p1.y + 8, p1.y - 16, easeOut);
          scale = lerp(0.2, 1, easeOut);
          opacity = easeOut;
          setIsRed(false);
        } else if (elapsed < RISE_DURATION + HOP1_DURATION) {
          // 2. Arc from first 'T' to second 'T' (solid white)
          const t = (elapsed - RISE_DURATION) / HOP1_DURATION;
          const startY = p1.y - 16;
          const arcHeight = 28;
          x = lerp(p1.x, p2.x, t);
          y = lerp(startY, p2.y, t) - Math.sin(t * Math.PI) * arcHeight;
          setIsRed(false);
        } else if (elapsed < RISE_DURATION + HOP1_DURATION + HOP2_DURATION) {
          // 3. Touch second 'T' (switch to solid red) & bounce onto the 'i'
          const t = (elapsed - RISE_DURATION - HOP1_DURATION) / HOP2_DURATION;
          const arcHeight = 20;
          x = lerp(p2.x, p3.x, t);
          y = lerp(p2.y, p3.y, t) - Math.sin(t * Math.PI) * arcHeight;
          setIsRed(true);
        } else if (
          elapsed <
          RISE_DURATION + HOP1_DURATION + HOP2_DURATION + PAUSE_DURATION
        ) {
          // 4. Rest as the dot of the 'i' for 4 seconds
          x = p3.x;
          y = p3.y;
          setIsRed(true);
        } else {
          // 5. Vanish after 4 seconds before restarting
          const t =
            (elapsed -
              (RISE_DURATION + HOP1_DURATION + HOP2_DURATION + PAUSE_DURATION)) /
            VANISH_DURATION;
          x = p3.x;
          y = p3.y;
          scale = lerp(1, 0, t);
          opacity = lerp(1, 0, t);
          setIsRed(true);
        }

        dot.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
        dot.style.opacity = String(opacity);
      }

      animationFrameId = requestAnimationFrame(animate);
    };

    animationFrameId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(animationFrameId);
  }, []);

  return (
    <main className="min-h-screen flex items-center justify-center bg-black text-white">
      <section className="text-center space-y-4">
        <h1
          ref={containerRef}
          className="relative inline-block text-5xl font-bold select-none"
        >
          {/* Animated Solid Dot */}
          <span
            ref={dotRef}
            className={`pointer-events-none absolute top-0 left-0 w-[9px] h-[9px] rounded-full z-10 will-change-transform transition-colors duration-150 ${isRed ? 'bg-red-500' : 'bg-white'
              }`}
            aria-hidden="true"
          />

          {/* Wordmark */}
          <span ref={t1Ref} className="inline-block">
            T
          </span>
          <span>ry</span>
          <span className="text-red-500">
            <span ref={t2Ref} className="inline-block">
              T
            </span>
            <span>r</span>
            {/* Turkish dotless 'ı' so the animated dot sits cleanly */}
            <span ref={iRef} className="inline-block">
              &#305;
            </span>
            <span>al</span>
          </span>
        </h1>

        <p className="text-gray-400 text-lg">
          Your Next Opportunity Starts Here.
        </p>

        <p className="text-sm text-gray-500">
          Football infrastructure for players and clubs.
        </p>
      </section>
    </main>
  );
}

export default App;