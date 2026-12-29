const sanitizeHtml = require('sanitize-html');

function excerpt(value, maxLength = 125) {
  const spaced = String(value || '').replace(/<\/(?:p|div|li|h[1-6]|tr|td|th|blockquote|section)>|<br\s*\/?>/gi, ' ');
  const plain = sanitizeHtml(spaced, {
    allowedTags: [],
    allowedAttributes: {},
    disallowedTagsMode: 'discard',
  })
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(?:39|x27);/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();

  if (plain.length <= maxLength) {
    return plain;
  }

  return `${plain.slice(0, maxLength).trimEnd()}...`;
}

function shortDate(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString('en-GH', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
}

function questionItem(question) {
  const date = shortDate(question.answeredAt);
  return {
    id: String(question._id),
    title: question.question,
    url: `/question/${question._id}`,
    meta: date ? `Answered ${date}` : 'Answered question',
    excerpt: excerpt(question.answer),
  };
}

function videoItem(category, count = 0) {
  return {
    id: String(category._id),
    title: category.title,
    url: `/video_categories/${category._id}`,
    meta: `${count} ${count === 1 ? 'video' : 'videos'}`,
    excerpt: '',
  };
}

function articleItem(article) {
  const publishedDate = shortDate(article.publishedAt);
  const addedDate = shortDate(article.createdAt);
  return {
    id: String(article._id),
    title: article.title,
    url: `/article/${article._id}`,
    meta: publishedDate ? `Published ${publishedDate}` : (addedDate ? `Added ${addedDate}` : 'Article'),
    excerpt: excerpt(article.content),
  };
}

module.exports = { excerpt, questionItem, videoItem, articleItem };
