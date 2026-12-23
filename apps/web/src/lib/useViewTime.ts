import { useEffect, useRef } from "react";
import { recordView } from "../api/foryou";

/**
 * Measures how long a post is at least 60% on screen and reports it for For you.
 * Returns a ref to put on the post's outer element.
 */
export function useViewTime<T extends HTMLElement>(postId: string, enabled = true) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element || typeof IntersectionObserver === "undefined") return;
    let since: number | null = null;
    const stop = () => {
      if (since !== null) recordView(postId, performance.now() - since);
      since = null;
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && document.visibilityState === "visible") since ??= performance.now();
        else stop();
      },
      { threshold: 0.6 },
    );
    const onHide = () => (document.visibilityState === "hidden" ? stop() : undefined);
    document.addEventListener("visibilitychange", onHide);
    observer.observe(element);
    return () => {
      stop();
      observer.disconnect();
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [postId, enabled]);
  return ref;
}
