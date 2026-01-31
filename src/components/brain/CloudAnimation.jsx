import React, { useEffect, useRef } from "react";

export default function CloudAnimation({ state = "idle", emotion = "calm" }) {
  const canvasRef = useRef(null);
  const rafRef = useRef();
  const timeRef = useRef(0);
  const energyRef = useRef(0);

  /* ---------------- AUDIO ENERGY (MIC) ---------------- */

  useEffect(() => {
    if (state !== "listening" && state !== "speaking") return;

    let analyser;
    let data;
    let ctx;

    navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
      ctx = new AudioContext();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      data = new Uint8Array(analyser.frequencyBinCount);

      const src = ctx.createMediaStreamSource(stream);
      src.connect(analyser);

      const loop = () => {
        analyser.getByteFrequencyData(data);
        energyRef.current =
          data.reduce((a, b) => a + b, 0) / data.length / 255;
        rafRef.current = requestAnimationFrame(loop);
      };
      loop();
    }).catch(err => {
      console.error("Microphone access denied:", err);
    });

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (ctx) ctx.close();
    };
  }, [state]);

  /* ---------------- BLACK SPHERE WITH NEON PINK HALO ---------------- */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;

    const SIZE = 80;
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    canvas.style.width = `${SIZE}px`;
    canvas.style.height = `${SIZE}px`;
    ctx.scale(dpr, dpr);

    const draw = () => {
      timeRef.current += 0.02;
      const t = timeRef.current;
      const cx = SIZE / 2;
      const cy = SIZE / 2;

      ctx.clearRect(0, 0, SIZE, SIZE);

      // Base sphere radius
      const baseRadius = 28;

      // Energy-based pulsation (stronger when speaking)
      const energy = state === "speaking"
        ? Math.sin(t * 8) * 0.3 + energyRef.current * 0.8
        : state === "listening"
          ? energyRef.current * 0.5
          : Math.sin(t * 2) * 0.1;

      const sphereRadius = baseRadius + energy * 4;

      // NEON PINK HALO (pulsates when speaking)
      if (state === "speaking" || state === "listening") {
        const haloIntensity = state === "speaking"
          ? 0.8 + Math.sin(t * 10) * 0.2 + energyRef.current * 0.3
          : 0.4;

        // Multiple halo layers for depth
        for (let i = 3; i >= 1; i--) {
          const haloRadius = sphereRadius + (i * 8) + Math.sin(t * 6 + i) * 3;
          const haloGradient = ctx.createRadialGradient(
            cx, cy, sphereRadius,
            cx, cy, haloRadius
          );

          const alpha = (haloIntensity / i) * 0.6;
          haloGradient.addColorStop(0, `rgba(255, 20, 147, ${alpha})`); // Deep pink
          haloGradient.addColorStop(0.5, `rgba(255, 105, 180, ${alpha * 0.5})`); // Hot pink
          haloGradient.addColorStop(1, `rgba(255, 20, 147, 0)`);

          ctx.fillStyle = haloGradient;
          ctx.beginPath();
          ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // BLACK SPHERE (core)
      const sphereGradient = ctx.createRadialGradient(
        cx - 8, cy - 8, 0,
        cx, cy, sphereRadius
      );
      sphereGradient.addColorStop(0, "#1a1a1a"); // Slightly lighter center
      sphereGradient.addColorStop(0.7, "#000000"); // Pure black
      sphereGradient.addColorStop(1, "#0a0a0a"); // Darker edge

      ctx.fillStyle = sphereGradient;
      ctx.beginPath();
      ctx.arc(cx, cy, sphereRadius, 0, Math.PI * 2);
      ctx.fill();

      // Glossy highlight on sphere
      const highlight = ctx.createRadialGradient(
        cx - 10, cy - 10, 0,
        cx - 10, cy - 10, 15
      );
      highlight.addColorStop(0, "rgba(255, 255, 255, 0.15)");
      highlight.addColorStop(1, "rgba(255, 255, 255, 0)");

      ctx.fillStyle = highlight;
      ctx.beginPath();
      ctx.arc(cx, cy, sphereRadius, 0, Math.PI * 2);
      ctx.fill();

      // Pink glow edge when speaking
      if (state === "speaking") {
        ctx.strokeStyle = `rgba(255, 20, 147, ${0.6 + Math.sin(t * 12) * 0.4})`;
        ctx.lineWidth = 2;
        ctx.shadowBlur = 20;
        ctx.shadowColor = "#ff1493";
        ctx.beginPath();
        ctx.arc(cx, cy, sphereRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      rafRef.current = requestAnimationFrame(draw);
    };

    draw();
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [state, emotion]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        transition: "transform 400ms cubic-bezier(0.34, 1.56, 0.64, 1)",
        transform:
          state === "speaking"
            ? "scale(1.15)"
            : state === "listening"
              ? "scale(1.08)"
              : "scale(1)",
        filter: state === "speaking"
          ? "drop-shadow(0 0 20px rgba(255, 20, 147, 0.6))"
          : "drop-shadow(0 0 10px rgba(0, 0, 0, 0.3))"
      }}
    />
  );
}