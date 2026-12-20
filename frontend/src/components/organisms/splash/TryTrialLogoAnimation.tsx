import { useEffect, useId, useRef, useState } from 'react';

interface TryTrialLogoAnimationProps {
  onSequenceComplete?: () => void;
}

const ENTRY_DURATION_MS = 280;
const HOP1_DURATION_MS = 580;
const HOP2_DURATION_MS = 580;
const SETTLE_DURATION_MS = 320;
const HOLD_DURATION_MS = 390;
const TOTAL_ANIMATION_MS =
  ENTRY_DURATION_MS +
  HOP1_DURATION_MS +
  HOP2_DURATION_MS +
  SETTLE_DURATION_MS +
  HOLD_DURATION_MS; // 2150ms (+ 350ms fade-out = 2500ms total splash)

function lerp(start: number, end: number, t: number): number {
  return start + (end - start) * t;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function TryTrialLogoAnimation({
  onSequenceComplete,
}: TryTrialLogoAnimationProps) {
  const uid = useId().replace(/:/g, '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const t1Ref = useRef<HTMLSpanElement | null>(null);
  const t2Ref = useRef<HTMLSpanElement | null>(null);
  const iRef = useRef<HTMLSpanElement | null>(null);
  const ballRef = useRef<HTMLDivElement | null>(null);
  const trailRef = useRef<HTMLDivElement | null>(null);

  const [isRed, setIsRed] = useState(false);
  const [showFlame, setShowFlame] = useState(false);

  const isRedRef = useRef(false);
  const showFlameRef = useRef(false);
  const completedRef = useRef(false);
  const onCompleteRef = useRef(onSequenceComplete);

  useEffect(() => {
    onCompleteRef.current = onSequenceComplete;
  }, [onSequenceComplete]);

  useEffect(() => {
    let rafId = 0;
    let startTime: number | null = null;

    const triggerComplete = (): void => {
      if (completedRef.current) return;
      completedRef.current = true;
      onCompleteRef.current?.();
    };

    // Safety timer guarantees smooth completion even in backgrounded tabs or tests
    const safetyTimer = window.setTimeout(
      triggerComplete,
      TOTAL_ANIMATION_MS + 100,
    );

    const animate = (timestamp: number): void => {
      if (startTime === null) startTime = timestamp;
      const elapsed = Math.min(timestamp - startTime, TOTAL_ANIMATION_MS);

      const container = containerRef.current;
      const t1 = t1Ref.current;
      const t2 = t2Ref.current;
      const iChar = iRef.current;
      const ball = ballRef.current;
      const trail = trailRef.current;

      if (container && t1 && t2 && iChar && ball) {
        const cRect = container.getBoundingClientRect();
        const t1Rect = t1.getBoundingClientRect();
        const t2Rect = t2.getBoundingClientRect();
        const iRect = iChar.getBoundingClientRect();

        if (cRect.width > 0 && iRect.width > 0) {
          const initialBallSize = Math.max(26, iRect.width * 1.6);
          const finalBallSize = Math.max(14, iRect.width * 0.88);
          const startScale = initialBallSize / finalBallSize;

          const p0 = {
            x: t1Rect.left - cRect.left - initialBallSize * 0.6,
            y: t1Rect.top - cRect.top - initialBallSize * 1.4,
          };
          const p1 = {
            x: t1Rect.left - cRect.left + t1Rect.width * 0.48,
            y: t1Rect.top - cRect.top - initialBallSize * 0.18,
          };
          const p2 = {
            x: t2Rect.left - cRect.left + t2Rect.width * 0.5,
            y: t2Rect.top - cRect.top - initialBallSize * 0.18,
          };
          const p3 = {
            x: iRect.left - cRect.left + iRect.width * 0.54,
            y: iRect.top - cRect.top + iRect.height * 0.13,
          };

          let x: number;
          let y: number;
          let scale: number;
          let rotate: number;
          let opacity = 1;
          let glow = 0;
          let trailOpacity = 0;
          let nextRed = false;
          let nextFlame = false;

          if (elapsed < ENTRY_DURATION_MS) {
            const t = easeOutCubic(elapsed / ENTRY_DURATION_MS);
            x = lerp(p0.x, p1.x, t);
            y = lerp(p0.y, p1.y, t);
            scale = startScale;
            rotate = lerp(-45, 0, t);
            opacity = Math.min(1, elapsed / 120);
            trailOpacity = 0.55 * (1 - t);
          } else if (elapsed < ENTRY_DURATION_MS + HOP1_DURATION_MS) {
            const t = (elapsed - ENTRY_DURATION_MS) / HOP1_DURATION_MS;
            const arcHeight = Math.max(36, iRect.height * 0.58);
            x = lerp(p1.x, p2.x, t);
            y = lerp(p1.y, p2.y, t) - Math.sin(t * Math.PI) * arcHeight;
            scale = startScale;
            rotate = lerp(0, 210, t);
            trailOpacity = Math.sin(t * Math.PI) * 0.45;
          } else if (
            elapsed <
            ENTRY_DURATION_MS + HOP1_DURATION_MS + HOP2_DURATION_MS
          ) {
            const t =
              (elapsed - ENTRY_DURATION_MS - HOP1_DURATION_MS) /
              HOP2_DURATION_MS;
            const arcHeight = Math.max(32, iRect.height * 0.52);
            x = lerp(p2.x, p3.x, t);
            y = lerp(p2.y, p3.y, t) - Math.sin(t * Math.PI) * arcHeight;
            scale = lerp(startScale, 1, t);
            rotate = lerp(210, 420, t);
            trailOpacity = Math.sin(t * Math.PI) * 0.5;
            nextRed = true;
            nextFlame = true;
            glow = Math.sin(t * Math.PI) * 0.85;
          } else if (
            elapsed <
            ENTRY_DURATION_MS +
              HOP1_DURATION_MS +
              HOP2_DURATION_MS +
              SETTLE_DURATION_MS
          ) {
            const t =
              (elapsed -
                ENTRY_DURATION_MS -
                HOP1_DURATION_MS -
                HOP2_DURATION_MS) /
              SETTLE_DURATION_MS;
            const microBounce = Math.sin(t * Math.PI) * 6;
            x = p3.x;
            y = p3.y - microBounce;
            scale = 1 + Math.sin(t * Math.PI) * 0.16;
            rotate = 420;
            glow = Math.sin(t * Math.PI);
            nextRed = true;
            nextFlame = t < 0.55;
          } else {
            x = p3.x;
            y = p3.y;
            scale = 1;
            rotate = 420;
            glow = 0.22;
            nextRed = true;
            nextFlame = false;
          }

          if (isRedRef.current !== nextRed) {
            isRedRef.current = nextRed;
            setIsRed(nextRed);
          }
          if (showFlameRef.current !== nextFlame) {
            showFlameRef.current = nextFlame;
            setShowFlame(nextFlame);
          }

          ball.style.width = `${finalBallSize}px`;
          ball.style.height = `${finalBallSize}px`;
          ball.style.transform = `translate3d(${x - finalBallSize / 2}px, ${
            y - finalBallSize / 2
          }px, 0) scale(${scale}) rotate(${rotate}deg)`;
          ball.style.opacity = String(opacity);
          ball.style.filter =
            glow > 0
              ? `drop-shadow(0 0 ${14 * glow}px rgba(239, 35, 60, ${
                  0.95 * glow
                })) drop-shadow(0 4px 8px rgba(0, 0, 0, 0.75))`
              : 'drop-shadow(0 4px 8px rgba(0, 0, 0, 0.75))';

          if (trail) {
            trail.style.width = `${finalBallSize * 1.4}px`;
            trail.style.height = `${finalBallSize * 0.9}px`;
            trail.style.transform = `translate3d(${
              x - finalBallSize * 1.15
            }px, ${y - finalBallSize * 0.45}px, 0) rotate(-18deg)`;
            trail.style.opacity = String(trailOpacity);
          }
        }
      }

      if (elapsed < TOTAL_ANIMATION_MS) {
        rafId = window.requestAnimationFrame(animate);
      } else {
        triggerComplete();
      }
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.clearTimeout(safetyTimer);
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  const whiteGradId = `ballShadeWhite-${uid}`;
  const redGradId = `ballShadeRed-${uid}`;
  const clipId = `ballClip-${uid}`;
  const flameGradId = `flameRibbon-${uid}`;

  return (
    <div className="relative flex flex-col items-center justify-center px-4 select-none">
      {/* Subtle atmospheric red spotlight behind "Trial" */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -inset-x-12 -inset-y-10 rounded-full blur-3xl transition-opacity duration-500 ${
          isRed
            ? 'opacity-45 bg-[radial-gradient(circle_at_64%_50%,rgba(239,35,60,0.45),transparent_65%)]'
            : 'opacity-15 bg-[radial-gradient(circle_at_50%_50%,rgba(255,255,255,0.12),transparent_65%)]'
        }`}
      />

      <div ref={containerRef} className="relative inline-flex items-baseline">
        {/* Motion streak behind bouncing ball */}
        <div
          ref={trailRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 z-0 rounded-full blur-sm transition-colors duration-200"
          style={{
            opacity: 0,
            background: isRed
              ? 'linear-gradient(90deg, transparent, rgba(239,35,60,0.65))'
              : 'linear-gradient(90deg, transparent, rgba(229,231,235,0.45))',
          }}
        />

        {/* Animated 3D Football */}
        <div
          ref={ballRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 z-20 will-change-transform"
        >
          <svg
            viewBox="0 0 100 100"
            className="h-full w-full overflow-visible"
          >
            <defs>
              <radialGradient id={whiteGradId} cx="34%" cy="28%" r="70%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="62%" stopColor="#e2e8f0" />
                <stop offset="100%" stopColor="#94a3b8" />
              </radialGradient>

              <radialGradient id={redGradId} cx="34%" cy="28%" r="70%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="55%" stopColor="#f1f5f9" />
                <stop offset="100%" stopColor="#cbd5e1" />
              </radialGradient>

              <clipPath id={clipId}>
                <circle cx="50" cy="50" r="47" />
              </clipPath>
            </defs>

            <circle
              cx="50"
              cy="50"
              r="47"
              fill={isRed ? `url(#${redGradId})` : `url(#${whiteGradId})`}
            />

            <g clipPath={`url(#${clipId})`}>
              <g
                stroke={isRed ? '#b91c1c' : '#475569'}
                strokeWidth="2.4"
                fill="none"
              >
                <path d="M50 32 L50 12" />
                <path d="M67 44 L86 36" />
                <path d="M61 64 L74 82" />
                <path d="M39 64 L26 82" />
                <path d="M33 44 L14 36" />
              </g>

              <polygon
                points="50,31 68,44 61,65 39,65 32,44"
                fill={isRed ? '#e11d2e' : '#18181b'}
              />
              <polygon
                points="50,0 66,10 50,16 34,10"
                fill={isRed ? '#e11d2e' : '#18181b'}
              />
              <polygon
                points="98,32 85,22 83,38 96,48"
                fill={isRed ? '#e11d2e' : '#18181b'}
              />
              <polygon
                points="82,92 72,79 85,74 94,85"
                fill={isRed ? '#e11d2e' : '#18181b'}
              />
              <polygon
                points="18,92 28,79 15,74 6,85"
                fill={isRed ? '#e11d2e' : '#18181b'}
              />
              <polygon
                points="2,32 15,22 17,38 4,48"
                fill={isRed ? '#e11d2e' : '#18181b'}
              />
            </g>
          </svg>
        </div>

        {/* Fiery red flame ribbon sweeping across "Trial" */}
        {showFlame ? (
          <svg
            aria-hidden="true"
            viewBox="0 0 340 120"
            className="pointer-events-none absolute -right-8 top-1/2 z-10 h-28 w-[64%] -translate-y-1/2 overflow-visible trytrial-flame-ribbon"
          >
            <defs>
              <linearGradient id={flameGradId} x1="0%" y1="50%" x2="100%" y2="50%">
                <stop offset="0%" stopColor="rgba(239,35,60,0)" />
                <stop offset="35%" stopColor="rgba(255,69,58,0.85)" />
                <stop offset="72%" stopColor="rgba(239,35,60,0.95)" />
                <stop offset="100%" stopColor="rgba(255,140,105,0)" />
              </linearGradient>
            </defs>
            <path
              d="M12 72 C75 30, 145 96, 225 46 C265 20, 305 26, 330 14 C308 46, 275 74, 220 76 C155 78, 92 98, 20 84 Z"
              fill={`url(#${flameGradId})`}
              style={{ filter: 'blur(4px)' }}
            />
            <path
              d="M28 66 C88 40, 152 82, 232 48 C268 32, 298 36, 322 28"
              stroke="rgba(255,190,175,0.85)"
              strokeWidth="3.5"
              strokeLinecap="round"
              fill="none"
              style={{ filter: 'blur(1.5px)' }}
            />
          </svg>
        ) : null}

        {/* Wordmark: "Try" in crisp 3D white, "Trial" igniting to 3D fiery red */}
        <h1 className="relative z-10 flex items-baseline font-display text-6xl font-black italic tracking-tight sm:text-7xl md:text-8xl">
          <span className="trytrial-3d-white">
            <span ref={t1Ref} className="inline-block">
              T
            </span>
            <span>ry</span>
          </span>

          <span
            className={`transition-all duration-300 ${
              isRed ? 'trytrial-3d-red' : 'trytrial-3d-white'
            }`}
          >
            <span ref={t2Ref} className="inline-block">
              T
            </span>
            <span>r</span>
            <span ref={iRef} className="inline-block">
              ı
            </span>
            <span>al</span>
          </span>
        </h1>
      </div>
    </div>
  );
}
