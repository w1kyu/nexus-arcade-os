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

/** @type {Record<string, string>} */
const ENDINGS = { 'audio/mp4': '.m4a', 'video/mp4': '.mp4', 'audio/ogg': '.ogg' };

/**
 * The name ending for what a MediaRecorder wrote: Firefox writes Ogg from sound alone, Safari MP4.
 * @param {string} mimeType  of the data: Firefox forgets the one of the recorder when it stops
 */
export const recordedEnding = (mimeType) => ENDINGS[mimeType.split(';')[0]] ?? '.webm';
