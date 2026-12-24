import { useEffect, useRef } from "react";

export function Particles({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !active || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const width = 300;
    const height = 190;
    canvas.width = width * window.devicePixelRatio;
    canvas.height = height * window.devicePixelRatio;
    context.scale(window.devicePixelRatio, window.devicePixelRatio);
    const sparks = Array.from({ length: 60 }, (_, index) => {
      const angle = (index / 60) * Math.PI * 2;
      const speed = 0.9 + ((index * 19) % 17) / 9;
      return { x: 150, y: 95, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, size: 1.5 + (index % 4) * 0.55, hue: index % 5 === 0 ? 45 : index % 3 === 0 ? 28 : 38 };
    });
    const start = performance.now();
    let frame = 0;
    const draw = (time: number) => {
      const elapsed = time - start;
      context.clearRect(0, 0, width, height);
      const progress = Math.min(1, elapsed / 780);
      for (const spark of sparks) {
        const x = 150 + spark.vx * elapsed * 0.1;
        const y = 95 + spark.vy * elapsed * 0.1 + elapsed * elapsed * 0.00006;
        context.globalAlpha = Math.max(0, 1 - progress);
        context.fillStyle = `hsl(${spark.hue} 96% 62%)`;
        context.beginPath();
        context.arc(x, y, spark.size * (1 - progress * 0.35), 0, Math.PI * 2);
        context.fill();
      }
      if (progress < 1) frame = requestAnimationFrame(draw);
      else context.clearRect(0, 0, width, height);
    };
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); context.clearRect(0, 0, width, height); };
  }, [active]);
  return <canvas ref={canvasRef} className="particle-canvas" aria-hidden="true" />;
}
