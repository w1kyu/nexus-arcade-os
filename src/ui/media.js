// @ts-check

/**
 * Files from MediaRecorder have no length in their header, so `duration` is Infinity and nothing
 * can seek in them. The browser finds the length when it seeks to the end.
 * @param {HTMLMediaElement} media
 */
export function findDuration(media) {
  media.addEventListener('loadedmetadata', () => {
    if (media.duration !== Infinity) return;
    const at = media.currentTime;
    media.addEventListener('durationchange', () => (media.currentTime = at), { once: true });
    media.currentTime = 1e9;
  });
}
