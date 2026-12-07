import { api } from './api.js';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SIZE = { photo: 5 * 1024 * 1024, cover: 10 * 1024 * 1024 };
const MAX_LABEL = { photo: '5 MB', cover: '10 MB' };

// Shared by the profile photo and cover photo pickers (Prompt 103). Same
// signed-upload pattern as HiveDashboardLayout.jsx's banner/logo upload,
// signed into profiles/{userId} via getProfileUploadSignature.
export async function uploadProfileImage(file, kind = 'photo') {
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error('Only JPEG, PNG or WebP images are allowed.');
  }
  const max = MAX_SIZE[kind] ?? MAX_SIZE.photo;
  if (file.size > max) {
    throw new Error(`Image must be under ${MAX_LABEL[kind] ?? MAX_LABEL.photo}.`);
  }

  const sigData = await api.get('/api/users/me/profile-upload-signature');

  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', sigData.api_key);
  formData.append('timestamp', String(sigData.timestamp));
  formData.append('signature', sigData.signature);
  formData.append('folder', sigData.folder);
  formData.append('allowed_formats', sigData.allowed_formats);

  const cloudRes = await fetch(
    `https://api.cloudinary.com/v1_1/${sigData.cloud_name}/image/upload`,
    { method: 'POST', body: formData },
  );
  const cloudData = await cloudRes.json();
  if (!cloudData.secure_url) {
    throw new Error(cloudData.error?.message ?? 'Upload failed — please try again.');
  }
  return cloudData.secure_url;
}
