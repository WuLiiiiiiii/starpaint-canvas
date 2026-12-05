import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import "./starry-mascot.css";

/** Shared original character, with an SVG fallback while the small 3D scene loads. */
export function StarryMascot({ size = 72, paused = false }: { size?: number; paused?: boolean }) {
    const gradient = `starry-${useId().replace(/:/g, "")}`;
    const rootRef = useRef<HTMLSpanElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const pausedRef = useRef(paused);
    const wakeRef = useRef(() => {});
    const [spatial, setSpatial] = useState(false);
    const [offscreen, setOffscreen] = useState(false);
    pausedRef.current = paused;
    useEffect(() => {
        const canvas = canvasRef.current, root = rootRef.current;
        if (!canvas || !root) return;
        let disposed = false, visible = true, frame = 0, previous = 0, elapsed = 0;
        let scene: ReturnType<typeof import("./starry-mascot-scene").createStarryMascotScene> | undefined;
        const stop = () => { cancelAnimationFrame(frame); frame = 0; previous = 0; };
        const draw = (now: number) => {
            frame = 0;
            if (disposed || !scene || document.hidden || !visible || pausedRef.current) return;
            if (!previous || now - previous >= 1000 / 30) {
                elapsed += previous ? Math.min((now - previous) / 1000, .1) : 0;
                previous = now; scene.render(elapsed);
            }
            frame = requestAnimationFrame(draw);
        };
        const wake = () => { stop(); if (scene && !disposed && !document.hidden && visible && !pausedRef.current) frame = requestAnimationFrame(draw); };
        wakeRef.current = wake;
        const resize = () => { scene?.resize(root.clientWidth, root.clientHeight); scene?.render(elapsed); };
        const sizeObserver = new ResizeObserver(resize);
        sizeObserver.observe(root);
        const visibilityObserver = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; setOffscreen(document.hidden || !visible); wake(); });
        visibilityObserver.observe(root);
        const onVisibility = () => { setOffscreen(document.hidden || !visible); wake(); };
        const onContextLost = (event: Event) => { event.preventDefault(); stop(); scene?.dispose(); scene = undefined; setSpatial(false); };
        document.addEventListener("visibilitychange", onVisibility);
        canvas.addEventListener("webglcontextlost", onContextLost);
        import("./starry-mascot-scene").then(({ createStarryMascotScene }) => {
            if (disposed) return;
            try { scene = createStarryMascotScene(canvas); resize(); setSpatial(true); wake(); }
            catch { stop(); scene?.dispose(); scene = undefined; setSpatial(false); }
        }).catch(() => { if (!disposed) setSpatial(false); });
        return () => {
            disposed = true; stop(); wakeRef.current = () => {};
            sizeObserver.disconnect(); visibilityObserver.disconnect();
            document.removeEventListener("visibilitychange", onVisibility);
            canvas.removeEventListener("webglcontextlost", onContextLost);
            scene?.dispose();
        };
    }, []);
    useEffect(() => { wakeRef.current(); }, [paused]);
    return <span ref={rootRef} className={`starry-mascot${spatial ? " is-spatial" : ""}${paused ? " is-paused" : ""}${offscreen ? " is-offscreen" : ""}`} style={{ width: size, height: size } as CSSProperties} aria-hidden="true">
        <span className="starry-mascot-motion starry-mascot-body">
            <canvas ref={canvasRef} className="starry-mascot-spatial" />
        </span>
        <svg viewBox="0 0 100 100" focusable="false">
            <defs><radialGradient id={gradient} cx="32%" cy="24%" r="77%">
                <stop stopColor="#454b51" /><stop offset=".45" stopColor="#242a30" /><stop offset="1" stopColor="#10161c" />
            </radialGradient></defs>
            <ellipse className="starry-mascot-shadow" cx="50" cy="95" rx="25" ry="3" fill="#080b10" opacity=".22" />
            <g className="starry-mascot-body"><g className="starry-mascot-head">
                <circle cx="50" cy="50" r="43" fill={`url(#${gradient})`} stroke="#b8d8f0" strokeOpacity=".14" strokeWidth=".6" />
                <g className="starry-mascot-gaze">
                    <g className="starry-mascot-eyes" fill="#f4f7fa">
                        <rect x="35" y="37" width="10" height="25" rx="5" transform="rotate(8 40 50)" />
                        <rect x="55" y="40" width="10" height="22" rx="5" transform="rotate(8 60 51)" />
                    </g>
                </g>
            </g></g>
        </svg>
    </span>;
}
