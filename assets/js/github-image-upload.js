/* ==========================================================================
   Med Atlas — GitHub Repo Image Uploader (WebP Compression -> GitHub Contents API)
   Phương án A: Bài soạn (.md) đồng bộ qua GitHub Gist, ảnh slide nén .webp
   và đẩy thẳng vào thư mục assets/slides/ trong Repo GitHub.
   ========================================================================== */

const DEFAULT_REPO = {
  owner: 'lmduy15042004-ai',
  repo: 'medatlas',
  branch: 'main',
};

/**
 * Nén file ảnh (PNG/JPG/clipboard screenshot) sang định dạng WebP gọn nhẹ.
 */
export async function compressToWebP(file, maxWidth = 1600, quality = 0.82) {
  const bitmap = await createImageBitmap(file);
  const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, width, height);
  if (typeof bitmap.close === 'function') bitmap.close();

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Không thể nén ảnh sang WebP.'))),
      'image/webp',
      quality
    );
  });

  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const str = String(reader.result || '');
      const idx = str.indexOf(',');
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(new Error('Không đọc được dữ liệu ảnh.'));
    reader.readAsDataURL(blob);
  });

  return {
    base64,
    blob,
    width,
    height,
    sizeKB: Math.round(blob.size / 1024),
  };
}

function sanitizeSegment(str, fallback = 'item') {
  const clean = String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || fallback;
}

/**
 * Tải ảnh .webp lên thư mục assets/slides/<subjectId>/ trong GitHub Repo.
 * Sử dụng GitHub Token đang cấu hình trong MedAtlasStore (cần tick quyền `repo` + `gist`).
 */
export async function uploadImageToGitHub(file, options = {}) {
  const gistCfg = window.MedAtlasStore?.getGistConfig?.() || {};
  const token = (options.token || gistCfg.token || '').trim();
  if (!token) {
    throw new Error(
      'Chưa kết nối GitHub Token. Hãy bấm nút "Đồng bộ" ở góc trên để dán Token (có tick quyền gist và repo).'
    );
  }

  const owner = options.owner || DEFAULT_REPO.owner;
  const repo = options.repo || DEFAULT_REPO.repo;
  const branch = options.branch || DEFAULT_REPO.branch;

  const subjectSlug = sanitizeSegment(options.subjectId, 'general');
  const lessonSlug = sanitizeSegment(options.lessonId, 'slide');
  const compressed = await compressToWebP(file);

  const stamp = Date.now().toString(36);
  const fileName = `${lessonSlug}-${stamp}.webp`;
  const repoPath = `assets/slides/${subjectSlug}/${fileName}`;

  const endpoint = `https://api.github.com/repos/${owner}/${repo}/contents/${repoPath}`;
  const res = await fetch(endpoint, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: `slides: add ${fileName}`,
      content: compressed.base64,
      branch,
    }),
  });

  if (!res.ok) {
    let errDetail = '';
    try {
      const errJson = await res.json();
      errDetail = errJson?.message || '';
    } catch (_) {}

    if (res.status === 401 || res.status === 403 || res.status === 404) {
      throw new Error(
        `GitHub từ chối tải ảnh (${res.status}). Hãy đảm bảo Token của bạn đã tick thêm quyền "repo" (Contents: Read & Write) ngoài quyền "gist". ${errDetail}`
      );
    }
    throw new Error(`Tải ảnh lên GitHub thất bại (${res.status}): ${errDetail}`);
  }

  // Dùng raw.githubusercontent.com để ảnh hiển thị NGAY LẬP TỨC không cần chờ CDN/Pages build lại
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${repoPath}`;
  return {
    url,
    repoPath,
    sizeKB: compressed.sizeKB,
    width: compressed.width,
    height: compressed.height,
  };
}
