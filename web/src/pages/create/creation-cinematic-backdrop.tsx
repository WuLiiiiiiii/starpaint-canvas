import { useEffect, useRef, useState } from "react";

export const cinematicClips = [
    { src: "/welcome/charge/sequence.mp4", poster: "/welcome/charge/factory-final.webp", credit: "Charge", anchor: "charge" },
    { src: "/welcome/wing-it/launch.mp4", poster: "/welcome/wing-it/launch.webp", credit: "Wing It!", anchor: "wing-it" },
    { src: "/welcome/spring/mountains-clean.mp4", poster: "/welcome/spring/mountains-clean.webp", credit: "Spring", anchor: "spring" },
    { src: "/welcome/spring/cloudsea.mp4", poster: "/welcome/spring/cloudsea.webp", credit: "Spring", anchor: "spring" },
    { src: "/welcome/spring/spirits.mp4", poster: "/welcome/spring/spirits.webp", credit: "Spring", anchor: "spring" },
    { src: "/welcome/spring/valley.mp4", poster: "/welcome/spring/valley.webp", credit: "Spring", anchor: "spring" },
    { src: "/welcome/spring/clifftop.mp4", poster: "/welcome/spring/clifftop.webp", credit: "Spring", anchor: "spring" },
    { src: "/welcome/spring/ember.mp4", poster: "/welcome/spring/ember.webp", credit: "Spring", anchor: "spring" },
    { src: "/welcome/spring/horizon.mp4", poster: "/welcome/spring/horizon.webp", credit: "Spring", anchor: "spring" },
    { src: "/welcome/wing-it/cockpit.mp4", poster: "/welcome/wing-it/cockpit.webp", credit: "Wing It!", anchor: "wing-it" },
    { src: "/welcome/spring/forest.mp4", poster: "/welcome/spring/forest.webp", credit: "Spring", anchor: "spring" },
    { src: "/welcome/spring/guardian.mp4", poster: "/welcome/spring/guardian.webp", credit: "Spring", anchor: "spring" },
    { src: "/welcome/spring/sunrise.mp4", poster: "/welcome/spring/sunrise.webp", credit: "Spring", anchor: "spring" },
];

/** Local, credited clips; only the visible homepage decodes video. */
export function CreationCinematicBackdrop() {
    const videoRef = useRef<HTMLVideoElement>(null);
    const [index, setIndex] = useState(0);
    const [failures, setFailures] = useState(0);
    const clip = cinematicClips[index];
    const failed = failures >= cinematicClips.length;
    const advance = () => setIndex((value) => (value + 1) % cinematicClips.length);

    useEffect(() => {
        const video = videoRef.current;
        if (!video || failed) return;
        let visible = false;
        const sync = () => {
            // The user explicitly requested an always-playing reel; chrome motion stays reduced separately.
            if (visible && !document.hidden) void video.play().catch(() => { /* Keep the poster if autoplay is blocked; retry on visibility change. */ });
            else video.pause();
        };
        const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); });
        observer.observe(video);
        document.addEventListener("visibilitychange", sync);
        return () => { observer.disconnect(); document.removeEventListener("visibilitychange", sync); video.pause(); };
    }, [index, failed]);

    return <>
        <div className="creation-cinema-backdrop" aria-hidden="true">
            <img src={clip.poster} alt="" fetchPriority="high" />
            {!failed ? <video key={clip.src} ref={videoRef} src={clip.src} poster={clip.poster} muted playsInline preload="auto" onEnded={advance} onPlaying={() => setFailures(0)} onError={() => { setFailures((value) => value + 1); advance(); }} /> : null}
        </div>
        <div className="creation-cinema-background-tools">
            <a href={`/welcome/credits.html#${clip.anchor}`} target="_blank" rel="noreferrer">背景素材 · {clip.credit} / Blender Studio</a>
        </div>
    </>;
}
