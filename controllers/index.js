const Question = require('../models/question');
const VideoCategory = require('../models/videoCategory');
const Video = require('../models/addVideo');
const Visitor = require('../models/visitor');
const Article = require('../models/article');
const LiveStreamSchedule = require('../models/live_stream_schedule');
const postController = require('./post');
const axios = require('axios');
const asyncHandler = require('express-async-handler');
const donationDetails = require('../utils/donationDetails');
const homeFeed = require('../utils/homeFeed');
const { buildFallbackVideos } = require('../utils/homeFallbackVideos');

// YouTube API Credentials
const YOUTUBE_API_KEY = 'AIzaSyCZV3KPk9vQK3Rrkwz4alWgslhHmoVSf14'; // Replace with your API Key
const CHANNEL_ID = 'UCuc74pUfHQ0w4wLxe9yeIRg'; // Replace with your channel ID
const HOME_PAGE_SIZE = 5;
const HOME_EAGER_LOAD_THRESHOLD = 25;
const HOME_FALLBACK_SAMPLE_SIZE = 12;

function getSiteUrl(req) {
  const configured = (process.env.SITE_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    return configured;
  }

  const forwardedProto = (req.headers['x-forwarded-proto'] || '').toString().split(',')[0].trim();
  const protocol = forwardedProto || req.protocol || 'https';
  const host = req.get('host') || '';
  return `${protocol}://${host}`;
}

function getPublicArticleFilter() {
  return {
    $or: [
      { status: 'published' },
      { status: { $exists: false } },
    ],
  };
}

async function fetchCurrentLiveVideoUrl() {
  try {
    const response = await axios.get('https://www.googleapis.com/youtube/v3/search', {
      params: {
        part: 'id',
        channelId: CHANNEL_ID,
        eventType: 'live',
        type: 'video',
        key: YOUTUBE_API_KEY,
      },
      timeout: 12000,
    });

    const items = response && response.data && Array.isArray(response.data.items)
      ? response.data.items
      : [];
    const videoId = items.length && items[0] && items[0].id ? items[0].id.videoId : '';

    if (videoId) {
      return {
        liveVideoUrl: `https://www.youtube.com/embed/${videoId}`,
        isLive: true,
        statusAvailable: true,
      };
    }
    return { liveVideoUrl: '', isLive: false, statusAvailable: true };
  } catch (error) {
    console.error('Error fetching live video:', error.message);
  }

  return {
    liveVideoUrl: '',
    isLive: false,
    statusAvailable: false,
  };
}

async function serializeVideoCategories(categories) {
  if (!categories.length) {
    return [];
  }

  const counts = await Video.aggregate([
    { $match: { category: { $in: categories.map((category) => category._id) } } },
    { $group: { _id: '$category', count: { $sum: 1 } } },
  ]);
  const countById = new Map(counts.map((entry) => [String(entry._id), entry.count]));
  return categories.map((category) => homeFeed.videoItem(category, countById.get(String(category._id)) || 0));
}

async function fetchFallbackVideos() {
  const videos = await Video.aggregate([
    { $sample: { size: HOME_FALLBACK_SAMPLE_SIZE } },
    { $project: { title: 1, youtubeUrl: 1 } },
  ]);
  return buildFallbackVideos(videos);
}

exports.index = asyncHandler(async (req, res) => {
  const noticeType = (req.query.liveClassNotice || '').trim();
  const liveClassNotice = noticeType === 'not_started'
    ? 'No class is active right now. Please wait for admin to start the live class.'
    : '';
  const liveVideoStatus = await fetchCurrentLiveVideoUrl();

  // Fetch video categories and answered questions from the database
  const [totalQuestions, totalVideoCategories, totalArticles, liveStreamSchedule] = await Promise.all([
    Question.countDocuments({ isAnswered: true }),
    VideoCategory.countDocuments(),
    Article.countDocuments(getPublicArticleFilter()),
    LiveStreamSchedule.findOne({}),
  ]);

  const shouldLazyLoadVideos = totalVideoCategories > HOME_EAGER_LOAD_THRESHOLD;
  const shouldLazyLoadArticles = totalArticles > HOME_EAGER_LOAD_THRESHOLD;

  const [videoCategories, questions, articles, postPayload, fallbackVideos] = await Promise.all([
    shouldLazyLoadVideos
      ? VideoCategory.find().sort({ _id: -1 }).limit(HOME_PAGE_SIZE)
      : VideoCategory.find().sort({ _id: -1 }),
    Question.find({ isAnswered: true }).sort({ createdAt: -1 }).limit(HOME_PAGE_SIZE),
    shouldLazyLoadArticles
      ? Article.find(getPublicArticleFilter()).sort({ createdAt: -1 }).limit(HOME_PAGE_SIZE)
      : Article.find(getPublicArticleFilter()).sort({ createdAt: -1 }),
    postController.fetchPostsSlice(0, postController.HOME_POST_PAGE_SIZE, req),
    fetchFallbackVideos(),
  ]);
  const homeVideoCategories = await serializeVideoCategories(videoCategories);
  
  // Update visitor count
  let visitor = await Visitor.findOne();
  if (!visitor) {
    visitor = new Visitor({ count: 1 });
  } else {
    visitor.count += 1;
  }
  await visitor.save();

  // Render the updated view
  const siteUrl = getSiteUrl(req);
  res.render('index', {
    donationDetails,
    liveVideoUrl: liveVideoStatus.liveVideoUrl,
    isLiveVideo: liveVideoStatus.isLive,
    liveStatusUnavailable: !liveVideoStatus.statusAvailable,
    fallbackVideos,
    videoCategories: homeVideoCategories,
    questions: questions.map(homeFeed.questionItem),
    visitorCount: visitor.count,
    articles: articles.map(homeFeed.articleItem),
    homePageSize: HOME_PAGE_SIZE,
    hasMoreQuestions: totalQuestions > questions.length,
    hasMoreVideos: totalVideoCategories > videoCategories.length,
    hasMoreArticles: totalArticles > articles.length,
    posts: postPayload.posts || [],
    postPageSize: postController.HOME_POST_PAGE_SIZE,
    hasMorePosts: Boolean(postPayload.hasMore),
    liveClassNotice,
    liveStreamSchedule: {
      startsAt: liveStreamSchedule && liveStreamSchedule.startsAt ? liveStreamSchedule.startsAt : null,
      note: liveStreamSchedule && liveStreamSchedule.note ? liveStreamSchedule.note : '',
    },
    seo: {
      title: 'At-Taqwa Foundation | Live Teachings, Questions, Videos, Articles',
      description: 'At-Taqwa Foundation offers live Islamic teachings, answered questions, curated videos, and articles for learners worldwide.',
      canonical: `${siteUrl}/`,
      ogType: 'website',
      image: '/images/attaqwa.jpg',
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: 'At-Taqwa Foundation',
          url: `${siteUrl}/`,
          logo: `${siteUrl}/images/attaqwa.jpg`,
          sameAs: [
            'https://www.facebook.com/TaqwaAnd?mibextid=ZbWKwL',
            'https://x.com/TaqwaAnd?s=09',
            'https://www.youtube.com/@at-taqwafoundationandhuman2761',
          ],
        },
        {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: 'At-Taqwa Foundation',
          url: `${siteUrl}/`,
          potentialAction: {
            '@type': 'SearchAction',
            target: `${siteUrl}/search?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        },
      ],
    },
  });
});

exports.getCurrentLiveStream = asyncHandler(async (req, res) => {
  const status = await fetchCurrentLiveVideoUrl();
  return res.json({
    liveVideoUrl: status.liveVideoUrl,
    isLive: status.isLive,
    statusAvailable: status.statusAvailable,
  });
});

exports.getHomeFallbackVideos = asyncHandler(async (req, res) => {
  res.json({ videos: await fetchFallbackVideos() });
});

exports.getHomeFeed = asyncHandler(async (req, res) => {
  const feedType = req.params.type;
  const skip = Math.max(0, parseInt(req.query.skip, 10) || 0);
  const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || HOME_PAGE_SIZE));

  let items = [];
  let total = 0;

  if (feedType === 'questions') {
    [items, total] = await Promise.all([
      Question.find({ isAnswered: true }).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Question.countDocuments({ isAnswered: true }),
    ]);

    return res.json({
      items: items.map(homeFeed.questionItem),
      hasMore: skip + items.length < total,
    });
  }

  if (feedType === 'videos') {
    [items, total] = await Promise.all([
      VideoCategory.find().sort({ _id: -1 }).skip(skip).limit(limit),
      VideoCategory.countDocuments(),
    ]);

    return res.json({
      items: await serializeVideoCategories(items),
      hasMore: skip + items.length < total,
    });
  }

  if (feedType === 'articles') {
    [items, total] = await Promise.all([
      Article.find(getPublicArticleFilter()).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Article.countDocuments(getPublicArticleFilter()),
    ]);

    return res.json({
      items: items.map(homeFeed.articleItem),
      hasMore: skip + items.length < total,
    });
  }

  res.status(400).json({ error: 'Invalid feed type.' });
});
