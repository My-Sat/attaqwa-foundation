const DEFAULT_VIDEO = {
  title: 'At-Taqwa Foundation video',
  youtubeUrl: 'https://www.youtube.com/embed/xjxOWSmSjnU',
};

function toFallbackVideo(video) {
  let url;
  try {
    url = new URL(String(video.youtubeUrl || ''));
  } catch (error) {
    return null;
  }

  const hostname = url.hostname.toLowerCase();
  let videoId = '';
  if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(hostname)) {
    const embedMatch = url.pathname.match(/^\/(?:embed|shorts)\/([A-Za-z0-9_-]{11})\/?$/);
    videoId = embedMatch ? embedMatch[1] : (url.pathname === '/watch' ? url.searchParams.get('v') : '');
  } else if (hostname === 'youtu.be' || hostname === 'www.youtu.be') {
    videoId = url.pathname.replace(/^\//, '').replace(/\/$/, '');
  }

  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId || '')) {
    return null;
  }

  return {
    id: videoId,
    title: String(video.title || 'Recorded video').trim().slice(0, 140) || 'Recorded video',
    embedUrl: `https://www.youtube.com/embed/${videoId}`,
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

function buildFallbackVideos(videos) {
  const seen = new Set();
  const result = [];
  for (const video of videos) {
    const item = toFallbackVideo(video);
    if (item && !seen.has(item.id)) {
      result.push(item);
      seen.add(item.id);
    }
  }

  if (!result.length) {
    result.push(toFallbackVideo(DEFAULT_VIDEO));
  }
  return result;
}

module.exports = { toFallbackVideo, buildFallbackVideos };
