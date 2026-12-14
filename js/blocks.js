// Renders a clue's content blocks (text / image / audio / video / YouTube).
import { h, parseYouTube, fmtTime } from './util.js';
import { mediaURL } from './db.js';

export const BLOCK_TYPES = {
  text: 'Text', image: 'Picture', audio: 'Sound', video: 'Video', youtube: 'YouTube',
};

export function textSizeClass(blocks) {
  const len = (blocks || []).filter(b => b.type === 'text').reduce((a, b) => a + (b.text || '').length, 0);
  const media = (blocks || []).some(b => b.type !== 'text');
  if (media) return len > 80 ? 'ts-s' : 'ts-m';
  return len < 50 ? 'ts-xl' : len < 110 ? 'ts-l' : len < 200 ? 'ts-m' : 'ts-s';
}

export function ytEmbedURL(b, autoplay) {
  const y = parseYouTube(b.url);
  if (!y) return null;
  const start = b.start ?? y.start, end = b.end ?? y.end;
  const p = new URLSearchParams({ autoplay: autoplay ? 1 : 0, rel: 0, modestbranding: 1, playsinline: 1 });
  if (start) p.set('start', start);
  if (end) p.set('end', end);
  return `https://www.youtube-nocookie.com/embed/${y.id}?${p}`;
}

/** mode: 'board' (big, plays media) | 'host' (compact summary) */
export function renderBlocks(blocks, { mode = 'board', autoplay = true } = {}) {
  const wrap = h('div', { class: `blocks blocks-${mode} ${textSizeClass(blocks)}` });
  for (const b of blocks || []) {
    if (b.type === 'text') {
      if ((b.text || '').trim()) wrap.append(h('div', { class: 'blk-text' }, b.text));
      continue;
    }
    if (mode === 'host') {
      if (b.type === 'image') {
        const img = h('img', { class: 'blk-thumb', alt: '' });
        src(b).then(u => u && (img.src = u));
        wrap.append(img);
      } else {
        const label = b.type === 'youtube'
          ? `▶ YouTube ${b.start != null ? fmtTime(b.start) : ''}${b.end != null ? '–' + fmtTime(b.end) : ''}`
          : `${b.type === 'audio' ? '♪ Sound' : '▶ Video'}${b.autoplay === false ? ' (manual play)' : ''}`;
        wrap.append(h('div', { class: 'blk-chip' }, label));
      }
      continue;
    }
    if (b.type === 'image') {
      const img = h('img', { class: 'blk-img', alt: '' });
      src(b).then(u => u && (img.src = u));
      wrap.append(img);
    } else if (b.type === 'audio') {
      const a = h('audio', { controls: true, class: 'blk-audio', preload: 'auto', 'data-autoplay': autoplay && b.autoplay !== false ? '1' : '0' });
      src(b).then(u => { if (!u) return; a.src = u; if (autoplay && b.autoplay !== false) a.play().catch(() => {}); });
      wrap.append(h('div', { class: 'blk-audio-wrap' }, h('div', { class: 'blk-note' }, '♪'), a));
    } else if (b.type === 'video') {
      const v = h('video', { controls: true, class: 'blk-video', playsinline: true, 'data-autoplay': autoplay && b.autoplay !== false ? '1' : '0' });
      src(b).then(u => { if (!u) return; v.src = u; if (autoplay && b.autoplay !== false) v.play().catch(() => {}); });
      wrap.append(v);
    } else if (b.type === 'youtube') {
      const url = ytEmbedURL(b, autoplay && b.autoplay !== false);
      wrap.append(url
        ? h('iframe', { class: 'blk-yt', src: url, allow: 'autoplay; encrypted-media', allowfullscreen: true, frameborder: 0 })
        : h('div', { class: 'blk-text' }, '(invalid YouTube link)'));
    }
  }
  return wrap;
}

function src(b) {
  if (b.url && b.type !== 'youtube') return Promise.resolve(b.url);
  return mediaURL(b.media);
}

export function plainText(blocks) {
  return (blocks || []).map(b => b.type === 'text' ? b.text : `[${BLOCK_TYPES[b.type]}]`).filter(Boolean).join(' ');
}
