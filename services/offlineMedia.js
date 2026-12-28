const axios = require('axios');
const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const MIME_TYPES = {
  audio: ['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac', 'audio/wav', 'audio/ogg', 'audio/webm'],
  pdf: ['application/pdf'],
  video: ['video/mp4', 'video/quicktime', 'video/webm'],
};
const MAX_BYTES = { audio: 300 * 1024 * 1024, pdf: 30 * 1024 * 1024, video: 5 * 1024 * 1024 * 1024 };

function mediaSettings() {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const streamToken = process.env.CLOUDFLARE_STREAM_API_TOKEN;
  const bucket = process.env.R2_BUCKET_NAME;
  const keyId = process.env.R2_ACCESS_KEY_ID;
  const secret = process.env.R2_SECRET_ACCESS_KEY;
  if (!accountId || !streamToken || !bucket || !keyId || !secret) {
    throw Object.assign(new Error('Offline media storage is not configured.'), { status: 503 });
  }
  return { accountId, streamToken, bucket, keyId, secret };
}

function r2Client(settings) {
  return new S3Client({
    region: 'auto',
    endpoint: process.env.R2_ENDPOINT || `https://${settings.accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: { accessKeyId: settings.keyId, secretAccessKey: settings.secret },
  });
}

function validateFile(kind, mimeType, sizeBytes) {
  const size = Number(sizeBytes);
  if (!MIME_TYPES[kind] || !MIME_TYPES[kind].includes(mimeType) || !Number.isSafeInteger(size)
    || size < 1 || size > MAX_BYTES[kind]) {
    throw Object.assign(new Error('Unsupported file type or size.'), { status: 400 });
  }
  return size;
}

async function streamRequest(method, path, data, headers = {}) {
  const { accountId, streamToken } = mediaSettings();
  const response = await axios({
    method, url: `https://api.cloudflare.com/client/v4/accounts/${accountId}/stream${path}`,
    data, timeout: 20000, maxRedirects: 0,
    headers: { Authorization: `Bearer ${streamToken}`, ...headers },
  });
  if (response.data && response.data.success === false) throw new Error('Cloudflare Stream rejected the request.');
  return response;
}

async function createVideoUpload({ fileName, mimeType, sizeBytes, maxDurationSeconds }) {
  validateFile('video', mimeType, sizeBytes);
  if (!Number.isSafeInteger(maxDurationSeconds) || maxDurationSeconds < 60 || maxDurationSeconds > 4 * 60 * 60) {
    throw Object.assign(new Error('Invalid maximum video duration.'), { status: 400 });
  }
  const metadata = [
    `name ${Buffer.from(String(fileName || 'class-video').slice(0, 120)).toString('base64')}`,
    'requiresignedurls',
    `maxDurationSeconds ${Buffer.from(String(maxDurationSeconds)).toString('base64')}`,
    `expiry ${Buffer.from(new Date(Date.now() + 60 * 60 * 1000).toISOString()).toString('base64')}`,
  ].join(',');
  const response = await streamRequest('post', '?direct_user=true', null, {
    'Tus-Resumable': '1.0.0', 'Upload-Length': String(sizeBytes), 'Upload-Metadata': metadata,
  });
  const uploadUrl = response.headers.location;
  const uid = response.headers['stream-media-id'];
  if (!uploadUrl || !/^[a-f0-9]{32}$/i.test(uid || '')) throw new Error('Cloudflare did not return a valid video upload URL.');
  return { uploadUrl, uid };
}

async function getVideo(uid) {
  const response = await streamRequest('get', `/${encodeURIComponent(uid)}`);
  return response.data.result;
}

async function getVideoToken(uid, accessExpiresAt) {
  const now = Math.floor(Date.now() / 1000);
  const expiry = Math.min(now + 2 * 60 * 60, Math.floor(new Date(accessExpiresAt).getTime() / 1000));
  if (expiry <= now) throw Object.assign(new Error('Session access has expired.'), { status: 403 });
  const response = await streamRequest('post', `/${encodeURIComponent(uid)}/token`, { exp: expiry });
  if (!response.data.result || !response.data.result.token) throw new Error('Unable to authorize video playback.');
  return response.data.result.token;
}

async function deleteVideo(uid) {
  await streamRequest('delete', `/${encodeURIComponent(uid)}`);
}

async function createFileUpload(key, mimeType) {
  const settings = mediaSettings();
  const client = r2Client(settings);
  try {
    return await getSignedUrl(client, new PutObjectCommand({
      Bucket: settings.bucket, Key: key, ContentType: mimeType,
    }), { expiresIn: 15 * 60 });
  } finally { client.destroy(); }
}

async function getFileMetadata(key) {
  const settings = mediaSettings();
  const client = r2Client(settings);
  try {
    return await client.send(new HeadObjectCommand({ Bucket: settings.bucket, Key: key }));
  } finally { client.destroy(); }
}

async function getFileUrl(key, accessExpiresAt) {
  const settings = mediaSettings();
  const remaining = Math.floor((new Date(accessExpiresAt).getTime() - Date.now()) / 1000);
  if (remaining <= 0) throw Object.assign(new Error('Session access has expired.'), { status: 403 });
  const client = r2Client(settings);
  try {
    return await getSignedUrl(client, new GetObjectCommand({ Bucket: settings.bucket, Key: key }), {
      expiresIn: Math.min(15 * 60, remaining),
    });
  } finally { client.destroy(); }
}

async function deleteFile(key) {
  const settings = mediaSettings();
  const client = r2Client(settings);
  try { await client.send(new DeleteObjectCommand({ Bucket: settings.bucket, Key: key })); }
  finally { client.destroy(); }
}

module.exports = {
  MIME_TYPES, MAX_BYTES, mediaSettings, validateFile, createVideoUpload, getVideo,
  getVideoToken, deleteVideo, createFileUpload, getFileMetadata, getFileUrl, deleteFile,
};
