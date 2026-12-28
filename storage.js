// Tự động đọc số phiên bản từ dòng CACHE_NAME bên trong file sw.js
(function initVersionBadge() {
  const verBadge = document.getElementById('appVersionBadge');
  if (!verBadge) return;

  fetch('./sw.js', { cache: 'no-store' })
    .then(r => r.text())
    .then(txt => {
      const m = txt.match(/CACHE_NAME\s*=\s*['"]([^'"]+)['"]/);
      if (m) {
        const ver = m[1].match(/v\d+[\w.-]*/i);
        verBadge.textContent = ver ? ver[0] : m[1];
      }
    })
    .catch(() => {
      verBadge.textContent = 'offline';
    });

  verBadge.title = 'Bấm để kiểm tra và ép cập nhật phiên bản mới';
  verBadge.onclick = async () => {
    if (!confirm('Xóa bộ nhớ đệm ứng dụng và tải lại phiên bản mới nhất?')) return;
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.unregister()));
      }
    } catch (e) {}
    window.location.reload(true);
  };
})();

const DB_NAME = 'MyTubeOfflineDB_v3';
let db;
function initDB() {
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const d = e.target.result;
      if (!d.objectStoreNames.contains('videos')) d.createObjectStore('videos', { keyPath: 'fileName' });
      if (!d.objectStoreNames.contains('handles')) d.createObjectStore('handles');
      if (!d.objectStoreNames.contains('cache')) d.createObjectStore('cache');
    };
    req.onsuccess = () => { db = req.result; resolve(); };
  });
}

const dbGet = (store, key) => new Promise((res) => {
  const req = db.transaction(store, 'readonly').objectStore(store).get(key);
  req.onsuccess = () => res(req.result); req.onerror = () => res(null);
});
const dbPut = (store, val, key) => new Promise((res) => {
  const tx = db.transaction(store, 'readwrite');
  key !== undefined ? tx.objectStore(store).put(val, key) : tx.objectStore(store).put(val);
  tx.oncomplete = () => res();
});
const dbGetAll = (store) => new Promise((res) => {
  const req = db.transaction(store, 'readonly').objectStore(store).getAll();
  req.onsuccess = () => res(req.result || []); req.onerror = () => res([]);
});
const dbDelete = (store, key) => new Promise((res) => {
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  tx.oncomplete = () => res();
});

let allVideos = [];
let channelAvatars = {};
let actorPhotoHandles = {};
let tagPhotoHandles = {};
let tagProfiles = {};
let libSubTab = 'ACTORS';
let previewMap = {};
let actorProfiles = {};
let actorAliasMap = {};
let activeChannel = 'ALL';
let searchQuery = '';
let sortMode = 'channel';

// --- QUẢN LÝ ĐA KHO KHÔNG GIỚI HẠN (MULTI-WORKSPACE) ---
let workspacesList = [];
let activeWsId = null;

async function initWorkspaces() {
  let savedList = await dbGet('cache', 'workspaces_meta');
  if (!savedList || !savedList.length) {
    const legacyHandle = await dbGet('handles', 'rootDir');
    const legacyCache = await dbGet('cache', 'workspaceData');
    if (legacyHandle) {
      const id = 'ws_default';
      savedList = [{ id, name: legacyHandle.name || 'Kho Chính' }];
      await dbPut('handles', legacyHandle, `dir_${id}`);
      if (legacyCache) await dbPut('cache', legacyCache, `data_${id}`);
      await dbPut('cache', savedList, 'workspaces_meta');
    } else {
      savedList = [];
    }
  }
  workspacesList = savedList;
  const lastId = localStorage.getItem('mytube_active_ws');
  activeWsId = workspacesList.some(w => w.id === lastId)
    ? lastId
    : (workspacesList[0] ? workspacesList[0].id : null);
  renderWorkspaceUI();
}

function renderWorkspaceUI() {
  const sel = document.getElementById('workspaceSelect');
  const badge = document.getElementById('activeWsBadge');
  if (!workspacesList.length) {
    sel.innerHTML = '<option value="">(Chưa có kho nào)</option>';
    badge.style.display = 'none';
    return;
  }
  sel.innerHTML = workspacesList.map(w =>
    `<option value="${w.id}" ${w.id === activeWsId ? 'selected' : ''}>📦 ${escapeHtml(w.name)}</option>`
  ).join('');

  const curWs = workspacesList.find(w => w.id === activeWsId);
  if (curWs) {
    badge.textContent = curWs.name;
    badge.style.display = 'inline-block';
  } else {
    badge.style.display = 'none';
  }
}

let sessionRootHandle = null;
let sessionRootWsId = null;
const sessionDirCache = new Map();

async function getActiveDirHandle() {
  if (!activeWsId) return null;
  if (sessionRootHandle && sessionRootWsId === activeWsId) return sessionRootHandle;
  const h = await dbGet('handles', `dir_${activeWsId}`);
  if (h) {
    sessionRootHandle = h;
    sessionRootWsId = activeWsId;
  }
  return h;
}

function clearSessionHandleCache() {
  sessionRootHandle = null;
  sessionRootWsId = null;
  sessionDirCache.clear();
}

async function resolveHandleByRelPath(rootHandle, relPath) {
  const parts = relPath.split('/').filter(Boolean);
  const fileName = parts.pop();
  let cur = rootHandle;

  if (parts.length > 0) {
    const dirKey = `${activeWsId}:${parts.join('/')}`;
    if (!sessionDirCache.has(dirKey)) {
      const dirPromise = (async () => {
        let d = rootHandle;
        for (let i = 0; i < parts.length; i++) {
          d = await d.getDirectoryHandle(parts[i]);
        }
        return d;
      })();
      sessionDirCache.set(dirKey, dirPromise);
    }
    try {
      cur = await sessionDirCache.get(dirKey);
    } catch (err) {
      sessionDirCache.delete(dirKey);
      throw err;
    }
  }
  return await cur.getFileHandle(fileName);
}

// Hàng đợi đọc ảnh bìa tối đa 2 luồng đồng thời
const imgTaskQueue = [];
let activeImgWorkers = 0;
const MAX_CONCURRENT_IMG_READS = 2;

function pumpImgQueue() {
  if (isWatchingNow) return;
  while (activeImgWorkers < MAX_CONCURRENT_IMG_READS && imgTaskQueue.length > 0) {
    const task = imgTaskQueue.shift();
    activeImgWorkers++;
    task().finally(() => {
      activeImgWorkers--;
      if (!isWatchingNow) pumpImgQueue();
    });
  }
}

function applyThumbUrlToAllMatchingImgs(fileName, url) {
  document.querySelectorAll('img[data-vfile]').forEach(el => {
    if (el.dataset.vfile === fileName) el.src = url;
  });
}

// === Đoạn thay thế ===
const MAX_CACHED_THUMB_URLS = 150;
const thumbLruTracker = [];

function registerThumbBlobLru(vidObj, url) {
  if (!vidObj || !url || !url.startsWith('blob:')) return;
  const existingIdx = thumbLruTracker.indexOf(vidObj);
  if (existingIdx !== -1) thumbLruTracker.splice(existingIdx, 1);
  thumbLruTracker.push(vidObj);

  while (thumbLruTracker.length > MAX_CACHED_THUMB_URLS) {
    const oldest = thumbLruTracker.shift();
    if (oldest && oldest.thumbUrl && oldest.thumbUrl.startsWith('blob:')) {
      URL.revokeObjectURL(oldest.thumbUrl);
      oldest.thumbUrl = null;
    }
  }
}

function revokeAllVideoThumbs() {
  while (thumbLruTracker.length > 0) {
    const item = thumbLruTracker.pop();
    if (item && item.thumbUrl && item.thumbUrl.startsWith('blob:')) {
      URL.revokeObjectURL(item.thumbUrl);
      item.thumbUrl = null;
    }
  }
  allVideos.forEach(v => {
    if (v.thumbUrl && v.thumbUrl.startsWith('blob:')) {
      URL.revokeObjectURL(v.thumbUrl);
      v.thumbUrl = null;
    }
  });
}

function enqueueThumbLoad(handleOrPath, imgEl, onLoadedUrl = null, attempt = 0, vidObj = null) {
  if (!handleOrPath || !imgEl) return;
  const targetFileName = vidObj ? vidObj.fileName : (imgEl.dataset.vfile || '');

  if (vidObj) {
    if (vidObj.thumbUrl) {
      imgEl.src = vidObj.thumbUrl;
      registerThumbBlobLru(vidObj, vidObj.thumbUrl);
      return;
    }
    if (vidObj._thumbLoading && attempt === 0) return;
    vidObj._thumbLoading = true;
  }

  imgTaskQueue.push(async () => {
    try {
      const f = await readFileSmart(handleOrPath);
      const url = URL.createObjectURL(f);
      if (vidObj) {
        vidObj.thumbUrl = url;
        vidObj._thumbLoading = false;
        registerThumbBlobLru(vidObj, url);
      }
      if (onLoadedUrl) onLoadedUrl(url);
      if (targetFileName) {
        applyThumbUrlToAllMatchingImgs(targetFileName, url);
      } else if (document.body.contains(imgEl)) {
        imgEl.src = url;
      }
    } catch (e) {
      if (attempt < 2) {
        setTimeout(() => {
          enqueueThumbLoad(handleOrPath, imgEl, onLoadedUrl, attempt + 1, vidObj);
        }, attempt === 0 ? 350 : 800);
      } else if (vidObj) {
        vidObj._thumbLoading = false;
      }
    }
  });
  pumpImgQueue();
}

async function readFileSmart(handleOrPath, customRoot = null) {
  if (!handleOrPath) throw new Error('Thiếu tham chiếu tệp');
  if (typeof handleOrPath === 'string') {
    const root = customRoot || (await getActiveDirHandle());
    if (!root) throw new Error('Chưa kết nối thư mục kho');
    const fh = await resolveHandleByRelPath(root, handleOrPath);
    return await fh.getFile();
  }
  return await handleOrPath.getFile();
}

const isAndroidDevice = /Android/i.test(navigator.userAgent);

function pickDirCompatible() {
  if (isAndroidDevice) {
    return window.showDirectoryPicker({ mode: 'read' });
  }
  return window.showDirectoryPicker({ mode: 'readwrite' }).catch((err) => {
    if (err.name === 'AbortError') throw err;
    return window.showDirectoryPicker({ mode: 'read' });
  });
}

async function addNewWorkspace() {
  try {
    const dirHandle = await pickDirCompatible();
    const customName = prompt('Đặt tên gợi nhớ cho kho phim này:', dirHandle.name || 'Kho Mới');
    if (customName === null) return;

    const id = 'ws_' + Date.now();
    const finalName = customName.trim() || dirHandle.name || 'Kho Mới';
    workspacesList.push({ id, name: finalName });
    activeWsId = id;
    localStorage.setItem('mytube_active_ws', id);

    clearSessionHandleCache();
    sessionRootHandle = dirHandle;
    sessionRootWsId = id;

    await dbPut('handles', dirHandle, `dir_${id}`);
    await dbPut('cache', workspacesList, 'workspaces_meta');
    renderWorkspaceUI();
    await loadWorkspace(dirHandle, isAndroidDevice ? 'FULL_BG' : 'FAST_SYNC');
  } catch (err) {
    if (err.name !== 'AbortError') alert(`Lỗi mở thư mục (${err.name}): ${err.message}`);
  }
}

async function renameCurrentWorkspace() {
  const curWs = workspacesList.find(w => w.id === activeWsId);
  if (!curWs) return;
  const newName = prompt('Nhập tên mới cho kho hiện tại:', curWs.name);
  if (!newName || !newName.trim()) return;
  curWs.name = newName.trim();
  await dbPut('cache', workspacesList, 'workspaces_meta');
  renderWorkspaceUI();
}

async function relinkCurrentWorkspace() {
  if (!activeWsId || !workspacesList.some(w => w.id === activeWsId)) {
    return addNewWorkspace();
  }
  try {
    const dirHandle = await pickDirCompatible();
    clearSessionHandleCache();
    sessionRootHandle = dirHandle;
    sessionRootWsId = activeWsId;
    await dbPut('handles', dirHandle, `dir_${activeWsId}`);
    await loadWorkspace(dirHandle, 'FAST_SYNC');
  } catch (err) {
    if (err.name !== 'AbortError') alert(`Lỗi chọn lại thư mục (${err.name}): ${err.message}`);
  }
}

async function deleteCurrentWorkspace() {
  const curWs = workspacesList.find(w => w.id === activeWsId);
  if (!curWs) return;
  if (!confirm(`Xóa hồ sơ "${curWs.name}" khỏi danh sách?`)) return;

  const delId = curWs.id;
  workspacesList = workspacesList.filter(w => w.id !== delId);
  clearSessionHandleCache();
  await dbDelete('handles', `dir_${delId}`);
  await dbDelete('cache', `data_${delId}`);
  await dbPut('cache', workspacesList, 'workspaces_meta');

  activeWsId = workspacesList[0] ? workspacesList[0].id : null;
  localStorage.setItem('mytube_active_ws', activeWsId || '');
  renderWorkspaceUI();

  if (activeWsId) {
    await restoreLastDirectory();
  } else {
    allVideos = [];
    document.getElementById('channelBar').style.display = 'none';
    document.getElementById('cwSection').style.display = 'none';
    document.getElementById('newSection').style.display = 'none';
    document.getElementById('shortsSection').style.display = 'none';
    document.getElementById('videoGrid').innerHTML = '';
    document.getElementById('emptyState').style.display = 'flex';
    document.getElementById('emptyState').innerHTML = `
      <h3>Chưa chọn thư mục phim</h3>
      <p>Chọn thư mục gốc chứa video, <b>data.csv</b> và <b>actors.csv</b>.</p>
      <button class="primary" onclick="addNewWorkspace()">📂 Chọn thư mục phim</button>
    `;
  }
}

const VIDEO_EXTS = ['.mp4', '.webm', '.mkv', '.mov', '.avi', '.m4v'];
const IMG_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];

async function pickDirectory() {
  await addNewWorkspace();
}

async function restoreLastDirectory() {
  await initWorkspaces();
  clearSessionHandleCache();
  const dirHandle = await getActiveDirHandle();
  if (!dirHandle) return;

  Object.values(channelAvatars).forEach(u => { if (u && u.startsWith('blob:')) URL.revokeObjectURL(u); });
  channelAvatars = {};
  activeChannel = 'ALL';
  searchQuery = '';
  document.getElementById('searchInput').value = '';

  if ((await dirHandle.queryPermission({ mode: 'readwrite' })) === 'granted' ||
      (await dirHandle.queryPermission({ mode: 'read' })) === 'granted') {
    const isOnline = await verifyDriveConnected(dirHandle);
    setOfflineBanner(!isOnline);
    await loadWorkspace(dirHandle, 'CACHE');
  } else {
    setOfflineBanner(false);
    const curWs = workspacesList.find(w => w.id === activeWsId);
    document.getElementById('emptyState').style.display = 'flex';
    document.getElementById('videoGrid').innerHTML = '';
    document.getElementById('channelBar').style.display = 'none';
    document.getElementById('cwSection').style.display = 'none';
    document.getElementById('newSection').style.display = 'none';
    document.getElementById('shortsSection').style.display = 'none';
    document.getElementById('emptyState').innerHTML = `
      <h3>Đã kết nối: ${escapeHtml(curWs ? curWs.name : 'Kho phim')}</h3>
      <p>Bấm nút bên dưới để cấp lại quyền đọc/ghi cho trình duyệt.</p>
      <button class="primary" onclick="requestSavedPermission()">🔓 Mở lại kho phim</button>
    `;
  }
}

function setOfflineBanner(isOffline) {
  const banner = document.getElementById('offlineDriveBanner');
  if (!banner) return;
  if (!isOffline) {
    banner.style.display = 'none';
    return;
  }
  const curWs = workspacesList.find(w => w.id === activeWsId);
  const wsName = curWs ? curWs.name : 'Kho phim';
  banner.textContent = `⚠️ Kho "${wsName}" đang ngoại tuyến — Bấm vào đây để thử kết nối lại`;
  banner.style.display = 'block';
}

document.getElementById('offlineDriveBanner').onclick = async () => {
  const dirHandle = await getActiveDirHandle();
  if (!dirHandle) return;
  try {
    const perm = await dirHandle.requestPermission({ mode: 'read' });
    if (perm === 'granted' && (await verifyDriveConnected(dirHandle))) {
      setOfflineBanner(false);
      await loadWorkspace(dirHandle, 'CACHE');
    } else {
      alert('⚠️ Ổ cứng vẫn chưa kết nối.');
    }
  } catch (e) {
    alert('⚠️ Ổ cứng vẫn chưa kết nối.');
  }
};

async function verifyDriveConnected(dirHandle) {
  try {
    for await (const _ of dirHandle.values()) { break; }
    return true;
  } catch (err) { return false; }
}

async function requestSavedPermission() {
  const dirHandle = await getActiveDirHandle();
  if (!dirHandle) return addNewWorkspace();
  try {
    let perm = await dirHandle.requestPermission({ mode: 'readwrite' });
    if (perm !== 'granted') perm = await dirHandle.requestPermission({ mode: 'read' });
    if (perm === 'granted') {
      if (!(await verifyDriveConnected(dirHandle))) {
        alert('⚠️ Chưa cắm ổ cứng! Vui lòng kiểm tra cáp USB OTG.');
        return;
      }
      setOfflineBanner(false);
      await loadWorkspace(dirHandle, 'CACHE');
    }
  } catch (err) {
    alert('⚠️ Không thể truy cập kho phim. Hãy bấm Menu ⋮ -> 📂 để chọn lại thư mục.');
  }
}

async function exportManifestJsonToDrive(rootHandle, payload) {
  try {
    if ((await rootHandle.queryPermission({ mode: 'readwrite' })) !== 'granted') return false;
    const fh = await rootHandle.getFileHandle('manifest_index.json', { create: true });
    const writable = await fh.createWritable();
    await writable.write(JSON.stringify(payload, null, 2));
    await writable.close();
    return true;
  } catch (e) { return false; }
}

let isBackgroundScanning = false;
let abortScanRequested = false;
let scanBannerHideTimer = null;
let wakeLockSentinel = null;

async function toggleScreenWakeLock(enable) {
  if (!('wakeLock' in navigator)) return;
  try {
    if (enable && !wakeLockSentinel) {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
    } else if (!enable && wakeLockSentinel) {
      await wakeLockSentinel.release();
      wakeLockSentinel = null;
    }
  } catch (e) {}
}

function updateScanBanner(text, pct = null, counterText = '', state = 'RUNNING', showStop = false) {
  const banner = document.getElementById('scanProgressBanner');
  const fillEl = document.getElementById('scanProgressFill');
  const txtEl = document.getElementById('scanProgressText');
  const cntEl = document.getElementById('scanProgressCounter');
  const stopBtn = document.getElementById('stopScanBtn');
  if (!banner) return;

  clearTimeout(scanBannerHideTimer);
  if (state === 'HIDDEN') {
    banner.classList.remove('open', 'done');
    if (fillEl) fillEl.style.width = '0%';
    return;
  }

  txtEl.textContent = text;
  if (pct !== null && !isNaN(pct)) {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    if (fillEl) fillEl.style.width = clamped + '%';
    cntEl.textContent = counterText ? `${clamped}% (${counterText})` : `${clamped}%`;
  } else {
    cntEl.textContent = counterText;
  }

  if (stopBtn) stopBtn.style.display = showStop ? 'inline-block' : 'none';
  banner.classList.add('open');
  banner.classList.toggle('done', state === 'DONE');

  if (state === 'DONE') {
    if (fillEl) fillEl.style.width = '100%';
    if (stopBtn) stopBtn.style.display = 'none';
    scanBannerHideTimer = setTimeout(() => {
      banner.classList.remove('open', 'done');
      if (fillEl) fillEl.style.width = '0%';
    }, 2800);
  }
}

document.getElementById('stopScanBtn').onclick = () => {
  abortScanRequested = true;
  updateScanBanner('Đang dừng và lưu phần đã quét...', null, '', 'RUNNING', false);
};

function runWithTimeout(promise, ms = 8000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), ms))
  ]);
}

function normNFC(str) {
  return String(str || '').normalize('NFC').trim().toLowerCase();
}

async function findSubdirByNFC(parentDir, targetName) {
  const targetNorm = normNFC(targetName);
  for await (const entry of parentDir.values()) {
    if (entry.kind === 'directory' && normNFC(entry.name) === targetNorm) {
      return entry;
    }
  }
  return null;
}

// LỚP 2: Cập nhật tăng dần từ manifest_index.json (Đã tích hợp quét bù tự động rescueWalk)
async function syncIncrementalFromManifest(rootHandle, idxData, oldState) {
  let { videoFiles, thumbMap, previewMap: prevMap, avatarHandles, actorPhotoHandles, tagPhotoHandles } = oldState;

  const oldVidMap = new Map(videoFiles.map(v => [normNFC(v.fileName), v]));
  const foldersToScan = new Map();
  const nextVideoFiles = [];

  for (const item of (idxData.videos || [])) {
    const key = normNFC(item.fileName);
    const existing = oldVidMap.get(key);
    const hasRealHandle = existing && existing.handle && typeof existing.handle !== 'string';
    const samePath = existing && normNFC(existing.relPath) === normNFC(item.relPath);

    if (hasRealHandle && samePath) {
      nextVideoFiles.push({
        fileName: item.fileName,
        baseName: item.baseName,
        folderChannel: item.channel || existing.folderChannel || 'Kho Phim',
        isShortFolder: !!item.isShortFolder,
        relPath: item.relPath,
        handle: existing.handle
      });
    } else {
      const parts = (item.relPath || '').split('/').filter(Boolean);
      parts.pop();
      const dirRel = parts.join('/');
      if (!foldersToScan.has(dirRel)) foldersToScan.set(dirRel, new Set());
      foldersToScan.get(dirRel).add(key);

      nextVideoFiles.push({
        fileName: item.fileName,
        baseName: item.baseName,
        folderChannel: item.channel || 'Kho Phim',
        isShortFolder: !!item.isShortFolder,
        relPath: item.relPath,
        handle: null
      });
    }
  }

  if (foldersToScan.size > 0) {
    let scannedFolderIdx = 0;
    const totalFolders = foldersToScan.size;
    const nextVidLookup = new Map(nextVideoFiles.map(v => [normNFC(v.fileName), v]));

    for (const [dirRel, neededNamesSet] of foldersToScan.entries()) {
      scannedFolderIdx++;
      const pct = 15 + Math.round((scannedFolderIdx / totalFolders) * 55);
      updateScanBanner(`Cập nhật thư mục: ${dirRel || 'Gốc'}`, pct, `${scannedFolderIdx}/${totalFolders}`);
      try {
        let curDir = rootHandle;
        const parts = dirRel ? dirRel.split('/').filter(Boolean) : [];
        for (const p of parts) {
          curDir = await runWithTimeout(findSubdirByNFC(curDir, p), 8000);
          if (!curDir) break;
        }
        if (curDir) {
          await runWithTimeout((async () => {
            for await (const entry of curDir.values()) {
              if (entry.kind === 'file') {
                const fKey = normNFC(entry.name);
                if (neededNamesSet.has(fKey) && nextVidLookup.has(fKey)) {
                  nextVidLookup.get(fKey).handle = entry;
                }
              }
            }
          })(), 8000);
        }
      } catch (e) {}
    }
  }

  // Bảo vệ: Nếu còn video mới trong manifest_index.json chưa lấy được FileHandle -> Quét bù tự động trên cây thư mục
  const missingVideos = nextVideoFiles.filter(v => !v.handle || typeof v.handle === 'string');
  if (missingVideos.length > 0) {
    updateScanBanner(`Đang tìm ${missingVideos.length} video mới trên ổ cứng...`, 72);
    const missingByName = new Map(missingVideos.map(v => [normNFC(v.fileName), v]));
    const skipDirs = ['thumbnails', 'avatars', 'actors', 'previews', 'tags', '_moi_tu_android', '_cach_ly_don_dep', 'tool', 'tools'];

    async function rescueWalk(dir) {
      if (missingByName.size === 0) return;
      try {
        for await (const entry of dir.values()) {
          if (missingByName.size === 0) break;
          if (entry.kind === 'file') {
            const k = normNFC(entry.name);
            if (missingByName.has(k)) {
              missingByName.get(k).handle = entry;
              missingByName.delete(k);
            }
          } else if (entry.kind === 'directory' && !skipDirs.includes(entry.name.toLowerCase())) {
            await rescueWalk(entry);
          }
        }
      } catch (e) {}
    }
    await rescueWalk(rootHandle);
  }

  videoFiles = nextVideoFiles.filter(v => v.handle && typeof v.handle !== 'string');

  const isImg = (n) => IMG_EXTS.some(ext => n.endsWith(ext));
  const syncSimpleAssetFolder = async (folderName, oldMap, jsonNamesList, filterFn, stepPct) => {
    const nextMap = {};
    let hasNewItem = false;

    for (const name of (jsonNamesList || [])) {
      const base = normNFC(name.replace(/\.[^/.]+$/, ''));
      const prev = oldMap[base];
      if (prev && typeof prev !== 'string' && normNFC(prev.name) === normNFC(name)) {
        nextMap[base] = prev;
      } else {
        hasNewItem = true;
      }
    }

    if (hasNewItem) {
      updateScanBanner(`Đồng bộ ${folderName}/...`, stepPct);
      try {
        const subDir = await runWithTimeout(findSubdirByNFC(rootHandle, folderName), 25000);
        if (subDir) {
          await runWithTimeout((async () => {
            for await (const entry of subDir.values()) {
              if (entry.kind === 'file' && filterFn(entry.name.toLowerCase())) {
                const base = normNFC(entry.name.replace(/\.[^/.]+$/, ''));
                nextMap[base] = entry;
              }
            }
          })(), 25000);
        }
      } catch (e) {
        console.warn(`Lỗi/Timeout khi đọc thư mục ${folderName}:`, e);
        return { ...oldMap, ...nextMap };
      }
    }
    return nextMap;
  };

  thumbMap = await syncSimpleAssetFolder('Thumbnails', thumbMap, idxData.thumbs, isImg, 78);
  prevMap = await syncSimpleAssetFolder('Previews', prevMap, idxData.previews, n => n.endsWith('.webp'), 84);
  avatarHandles = await syncSimpleAssetFolder('Avatars', avatarHandles, idxData.avatars, isImg, 89);
  tagPhotoHandles = await syncSimpleAssetFolder('Tags', tagPhotoHandles, idxData.tags, isImg, 93);

  let hasNewActorImg = false;
  const nextActors = {};
  for (const name of (idxData.actors || [])) {
    const base = name.replace(/\.[^/.]+$/, '').trim();
    const subM = base.match(/^(.+)_([1-4])$/);
    if (subM) {
      const k = normNFC(subM[1]);
      const idx = parseInt(subM[2], 10) - 1;
      const prev = actorPhotoHandles[k]?.subs?.[idx];
      if (prev && typeof prev !== 'string' && normNFC(prev.name) === normNFC(name)) {
        if (!nextActors[k]) nextActors[k] = { main: null, subs: [] };
        nextActors[k].subs[idx] = prev;
      } else {
        hasNewActorImg = true;
      }
    } else {
      const k = normNFC(base);
      const prev = actorPhotoHandles[k]?.main;
      if (prev && typeof prev !== 'string' && normNFC(prev.name) === normNFC(name)) {
        if (!nextActors[k]) nextActors[k] = { main: null, subs: [] };
        nextActors[k].main = prev;
      } else {
        hasNewActorImg = true;
      }
    }
  }

  if (hasNewActorImg) {
    updateScanBanner('Đồng bộ Actors/...', 97);
    try {
      const actDir = await runWithTimeout(findSubdirByNFC(rootHandle, 'Actors'), 25000);
      if (actDir) {
        await runWithTimeout((async () => {
          for await (const entry of actDir.values()) {
            if (entry.kind === 'file' && isImg(entry.name.toLowerCase())) {
              const base = entry.name.replace(/\.[^/.]+$/, '').trim();
              const subM = base.match(/^(.+)_([1-4])$/);
              if (subM) {
                const k = normNFC(subM[1]);
                if (!nextActors[k]) nextActors[k] = { main: null, subs: [] };
                nextActors[k].subs[parseInt(subM[2], 10) - 1] = entry;
              } else {
                const k = normNFC(base);
                if (!nextActors[k]) nextActors[k] = { main: null, subs: [] };
                nextActors[k].main = entry;
              }
            }
          }
        })(), 25000);
      }
      actorPhotoHandles = nextActors;
    } catch (e) {
      console.warn('Lỗi/Timeout khi đọc thư mục Actors:', e);
      actorPhotoHandles = { ...actorPhotoHandles, ...nextActors };
    }
  } else {
    actorPhotoHandles = nextActors;
  }

  return { videoFiles, thumbMap, previewMap: prevMap, avatarHandles, actorPhotoHandles, tagPhotoHandles };
}

async function loadWorkspace(rootHandle, scanMode = 'CACHE') {
  const wsKey = `data_${activeWsId}`;
  document.getElementById('emptyState').style.display = 'none';
  const badge = document.getElementById('appVersionBadge');
  if (!badge.dataset.oldVer) badge.dataset.oldVer = badge.textContent;

  const cached = (await dbGet('cache', wsKey)) || {};
  let thumbMap = cached.thumbMap || {};
  let videoFiles = cached.videoFiles || [];
  let androidInboxFiles = cached.androidInboxFiles || [];
  let csvMap = cached.csvMap || {};
  let avatarHandles = cached.avatarHandles || {};
  previewMap = cached.previewMap || {};
  actorProfiles = cached.actorProfiles || {};
  actorAliasMap = cached.actorAliasMap || {};
  actorPhotoHandles = cached.actorPhotoHandles || {};
  tagPhotoHandles = cached.tagPhotoHandles || {};
  tagProfiles = cached.tagProfiles || {};

  const readTextSafe = async (fileName) => {
    try {
      const fh = await rootHandle.getFileHandle(fileName);
      return await (await fh.getFile()).text();
    } catch (e) { return null; }
  };

  if (scanMode === 'CACHE' || scanMode === 'FAST_SYNC') {
    if (scanMode === 'FAST_SYNC') {
      badge.textContent = 'Đồng bộ...';
      updateScanBanner('Đang đọc mục lục & CSV...', 5);
    }

    const [manifestText, actText, csvText, tagCsvText] = await Promise.all([
      scanMode === 'FAST_SYNC' ? readTextSafe('manifest_index.json') : Promise.resolve(null),
      readTextSafe('actors.csv'),
      readTextSafe('data.csv'),
      readTextSafe('tags.csv')
    ]);

    if (actText !== null) {
      actorProfiles = {}; actorAliasMap = {};
      parseActorsCSV(actText);
    }
    if (csvText !== null) {
      csvMap = parseFilmsCSV(csvText);
    }
    if (tagCsvText !== null) {
      tagProfiles = {};
      parseTagsCSV(tagCsvText);
    }

    if (scanMode === 'FAST_SYNC') {
      const hasAnyRealHandle = videoFiles.some(v => v.handle && typeof v.handle !== 'string');
      if (!manifestText || !hasAnyRealHandle) {
        badge.textContent = badge.dataset.oldVer;
        runFullScanInBackground(rootHandle, wsKey);
        return;
      }

      try {
        updateScanBanner('Đang đối chiếu thay đổi...', 12);
        const idxData = JSON.parse(manifestText);
        const synced = await syncIncrementalFromManifest(rootHandle, idxData, {
          videoFiles, thumbMap, previewMap, avatarHandles, actorPhotoHandles, tagPhotoHandles
        });
        videoFiles = synced.videoFiles;
        thumbMap = synced.thumbMap;
        previewMap = synced.previewMap;
        avatarHandles = synced.avatarHandles;
        actorPhotoHandles = synced.actorPhotoHandles;
        tagPhotoHandles = synced.tagPhotoHandles;
      } catch (e) {
        updateScanBanner('', null, '', 'HIDDEN');
        alert('⚠️ Tệp manifest_index.json bị lỗi định dạng: ' + e.message);
      }
      badge.textContent = badge.dataset.oldVer;
    }

    if (actText !== null || csvText !== null || tagCsvText !== null || scanMode === 'FAST_SYNC') {
      await dbPut('cache', {
        videoFiles, androidInboxFiles, thumbMap, previewMap, csvMap, avatarHandles,
        actorProfiles, actorAliasMap, actorPhotoHandles, tagPhotoHandles, tagProfiles
      }, wsKey);
    }

    if (scanMode === 'FAST_SYNC') {
      updateScanBanner('Cập nhật hoàn tất', 100, `${videoFiles.length} video`, 'DONE');
    }
  }

  if (scanMode === 'ANDROID_INBOX') {
    badge.textContent = 'Đang quét...';
    updateScanBanner('Đang quét thư mục tạm...', 10, '0 video');
    const freshInbox = [];
    try {
      const inboxDir = await findSubdirByNFC(rootHandle, '_Moi_tu_android');
      if (!inboxDir) throw new Error('Not found');
      const entries = [];
      for await (const entry of inboxDir.values()) {
        if (entry.kind === 'file' && VIDEO_EXTS.some(ext => entry.name.toLowerCase().endsWith(ext))) {
          entries.push(entry);
        }
      }
      entries.forEach((entry, idx) => {
        freshInbox.push({
          fileName: entry.name,
          baseName: entry.name.replace(/\.[^/.]+$/, ''),
          folderChannel: 'Mới tải (Android)',
          isShortFolder: false,
          isAndroidInbox: true,
          handle: entry
        });
        const pct = 20 + Math.round(((idx + 1) / Math.max(1, entries.length)) * 80);
        updateScanBanner('Đang quét thư mục tạm...', pct, `${idx + 1}/${entries.length}`);
      });
      updateScanBanner('Quét thư mục tạm xong', 100, `${freshInbox.length} video`, 'DONE');
    } catch (e) {
      updateScanBanner('', null, '', 'HIDDEN');
      alert('Chưa có thư mục "_Moi_tu_android".');
    }
    androidInboxFiles = freshInbox;
    await dbPut('cache', {
      videoFiles, androidInboxFiles, thumbMap, previewMap, csvMap, avatarHandles,
      actorProfiles, actorAliasMap, actorPhotoHandles, tagPhotoHandles, tagProfiles
    }, wsKey);
    badge.textContent = badge.dataset.oldVer;
  }

  if (scanMode === 'FULL_BG' || (videoFiles.length === 0 && androidInboxFiles.length === 0)) {
    runFullScanInBackground(rootHandle, wsKey);
    if (videoFiles.length === 0 && androidInboxFiles.length === 0) return;
  }

  videoFiles = videoFiles.filter(v => v.handle && typeof v.handle !== 'string');

  await Promise.all(Object.entries(avatarHandles).map(async ([k, handle]) => {
    if (channelAvatars[k] || typeof handle === 'string') return;
    try { channelAvatars[k] = URL.createObjectURL(await readFileSmart(handle, rootHandle)); } catch (e) {}
  }));

  const allSavedList = await dbGetAll('videos');
  const savedMap = {};
  for (const item of allSavedList) savedMap[item.fileName] = item;

  const merged = [];
  const combinedFiles = [...videoFiles];
  const existingNamesSet = new Set(videoFiles.map(v => normNFC(v.fileName)));
  androidInboxFiles.forEach(item => {
    if (!existingNamesSet.has(normNFC(item.fileName))) combinedFiles.push(item);
  });

  for (const vf of combinedFiles) {
    const row = csvMap[vf.fileName.toLowerCase()] || {};
    const saved = savedMap[vf.fileName] || {};

    const rawThumb = thumbMap[normNFC(vf.baseName)];
    const thumbHandle = (rawThumb && typeof rawThumb !== 'string') ? rawThumb : null;
    const thumbUrl = thumbHandle ? null : (saved.autoThumb || null);
    if (thumbHandle && saved.autoThumb) {
      saved.autoThumb = null;
      dbPut('videos', saved).catch(() => {});
    }

    const rawActors = splitMultiTags(row.dien_vien);
    const normalizedActors = [...new Set(rawActors.map(resolveActorName))];
    const genreList = splitMultiTags(row.the_loai);
    const allAliases = normalizedActors.flatMap(a => actorProfiles[a] ? actorProfiles[a].aliases : []);
    const rawSearchBlob = [
      row.ten_hien_thi || vf.baseName,
      row.kenh || vf.folderChannel,
      row.bo_phim || '',
      row.dao_dien || '',
      row.quoc_gia || '',
      row.nam || '',
      ...normalizedActors,
      ...rawActors,
      ...allAliases,
      ...genreList
    ].join(' | ').toLowerCase();
    const noAccentBlob = rawSearchBlob.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
    const dur = parseDurationStr(row.thoi_luong) || saved.duration || 0;
    const qual = row.chat_luong || saved.quality || '';

    merged.push({
      fileName: vf.fileName,
      baseName: vf.baseName,
      fileHandle: vf.handle,
      title: row.ten_hien_thi || vf.baseName,
      series: row.bo_phim || '',
      episode: row.tap || '',
      channel: getQueuedChannelOverride(vf.fileName) || row.kenh || vf.folderChannel,
      year: row.nam || '',
      country: row.quoc_gia || '',
      director: row.dao_dien || '',
      actors: normalizedActors,
      rawActorsLower: rawActors.map(a => a.toLowerCase()),
      genres: genreList,
      searchRaw: rawSearchBlob,
      searchClean: noAccentBlob,
      desc: row.mo_ta || '',
      duration: dur,
      quality: qual,
      isShort: !!vf.isShortFolder || (dur > 0 && dur <= 120),
      progress: saved.progress || 0,
      liked: !!saved.liked,
      thumbUrl: thumbUrl,
      thumbHandle: thumbHandle,
      autoThumb: saved.autoThumb || null
    });
  }

  allVideos = merged;
  renderChannelBar();
  renderHome();

  if (scanMode === 'ANDROID_INBOX') {
    fillMissingMetadata();
  }
}

async function runFullScanInBackground(rootHandle, wsKey) {
  if (isBackgroundScanning) return;
  isBackgroundScanning = true;
  abortScanRequested = false;
  await toggleScreenWakeLock(true);

  const badge = document.getElementById('appVersionBadge');
  if (!badge.dataset.oldVer) badge.dataset.oldVer = badge.textContent;
  badge.textContent = 'Đang quét...';
  updateScanBanner('Đang đọc CSV & thư mục ảnh...', 2, '', 'RUNNING', true);

  const waitIfWatching = async () => {
    while (isWatchingNow && !abortScanRequested) {
      badge.textContent = 'Tạm dừng';
      updateScanBanner('Tạm dừng quét để phát video...', null, '', 'RUNNING', true);
      await new Promise(r => setTimeout(r, 800));
      badge.textContent = 'Đang quét...';
    }
  };

  try {
    const readTextSafe = async (fn) => {
      try { return await (await (await rootHandle.getFileHandle(fn)).getFile()).text(); } catch (e) { return null; }
    };
    const [actText, csvText, tagCsvText] = await Promise.all([
      readTextSafe('actors.csv'), readTextSafe('data.csv'), readTextSafe('tags.csv')
    ]);

    actorProfiles = {}; actorAliasMap = {};
    if (actText) parseActorsCSV(actText);
    let csvMap = csvText ? parseFilmsCSV(csvText) : {};
    tagProfiles = {};
    if (tagCsvText) parseTagsCSV(tagCsvText);

    const listFilesInSubdir = async (subName, filterFn, stepPct) => {
      const names = [], map = {};
      try {
        const d = await runWithTimeout(findSubdirByNFC(rootHandle, subName), 8000);
        if (!d) return { names, map };
        updateScanBanner(`Đang quét ${subName}/...`, stepPct, '', 'RUNNING', true);
        await runWithTimeout((async () => {
          for await (const entry of d.values()) {
            if (abortScanRequested) break;
            await waitIfWatching();
            if (entry.kind === 'file' && filterFn(entry.name.toLowerCase())) {
              names.push(entry.name);
              const base = normNFC(entry.name.replace(/\.[^/.]+$/, ''));
              map[base] = entry;
            }
          }
        })(), 15000);
      } catch (e) {}
      return { names, map };
    };

    const isImg = (n) => IMG_EXTS.some(ext => n.endsWith(ext));
    const avRes = await listFilesInSubdir('Avatars', isImg, 5);
    const thRes = await listFilesInSubdir('Thumbnails', isImg, 10);
    const prRes = await listFilesInSubdir('Previews', (n) => n.endsWith('.webp'), 15);
    const tgRes = await listFilesInSubdir('Tags', isImg, 18);

    const actorNames = [], newActorPhotoHandles = {};
    try {
      const actDir = await runWithTimeout(findSubdirByNFC(rootHandle, 'Actors'), 8000);
      if (actDir) {
        updateScanBanner('Đang quét Actors/...', 22, '', 'RUNNING', true);
        await runWithTimeout((async () => {
          for await (const entry of actDir.values()) {
            if (abortScanRequested) break;
            await waitIfWatching();
            if (entry.kind === 'file' && isImg(entry.name.toLowerCase())) {
              actorNames.push(entry.name);
              const base = entry.name.replace(/\.[^/.]+$/, '').trim();
              const subM = base.match(/^(.+)_([1-4])$/);
              if (subM) {
                const k = normNFC(subM[1]);
                if (!newActorPhotoHandles[k]) newActorPhotoHandles[k] = { main: null, subs: [] };
                newActorPhotoHandles[k].subs[parseInt(subM[2], 10) - 1] = entry;
              } else {
                const k = normNFC(base);
                if (!newActorPhotoHandles[k]) newActorPhotoHandles[k] = { main: null, subs: [] };
                newActorPhotoHandles[k].main = entry;
              }
            }
          }
        })(), 15000);
      }
    } catch (e) {}

    const IGNORE_DIRS = ['thumbnails', 'avatars', 'actors', 'previews', 'tags', '_moi_tu_android', '_cach_ly_don_dep', 'tool', 'tools'];
    const topDirs = [];
    const rootFiles = [];
    for await (const entry of rootHandle.values()) {
      if (entry.kind === 'directory' && !IGNORE_DIRS.includes(entry.name.toLowerCase())) {
        topDirs.push(entry);
      } else if (entry.kind === 'file' && VIDEO_EXTS.some(ext => entry.name.toLowerCase().endsWith(ext))) {
        rootFiles.push(entry);
      }
    }

    const freshVideoFiles = [], jsonVideos = [];
    let lastCheckpoint = 0;

    const saveRollingCache = async () => {
      const cached = (await dbGet('cache', wsKey)) || {};
      await dbPut('cache', {
        videoFiles: freshVideoFiles,
        androidInboxFiles: cached.androidInboxFiles || [],
        thumbMap: thRes.map,
        previewMap: prRes.map,
        csvMap,
        avatarHandles: avRes.map,
        actorProfiles,
        actorAliasMap,
        actorPhotoHandles: newActorPhotoHandles,
        tagPhotoHandles: tgRes.map,
        tagProfiles
      }, wsKey);
    };

    for (const rf of rootFiles) {
      const baseName = rf.name.replace(/\.[^/.]+$/, '');
      freshVideoFiles.push({ fileName: rf.name, baseName, folderChannel: 'Kho Phim', isShortFolder: false, relPath: rf.name, handle: rf });
      jsonVideos.push({ fileName: rf.name, baseName, channel: 'Kho Phim', isShortFolder: false, relPath: rf.name });
    }

    async function walkVideos(dir, parentFolder = '', relPrefix = '', isShort = false, basePct = 25, spanPct = 70) {
      if (abortScanRequested) return;
      try {
        await runWithTimeout((async () => {
          for await (const entry of dir.values()) {
            if (abortScanRequested) break;
            await waitIfWatching();
            if (entry.kind === 'file') {
              const lower = entry.name.toLowerCase();
              if (VIDEO_EXTS.some(ext => lower.endsWith(ext))) {
                const dirLow = dir.name.toLowerCase();
                const isShortFlag = isShort || dirLow === 'shorts';
                const chName = parentFolder || 'Kho Phim';
                const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
                const baseName = entry.name.replace(/\.[^/.]+$/, '');
                freshVideoFiles.push({
                  fileName: entry.name, baseName, folderChannel: chName,
                  isShortFolder: isShortFlag, relPath, handle: entry
                });
                jsonVideos.push({
                  fileName: entry.name, baseName, channel: chName,
                  isShortFolder: isShortFlag, relPath
                });

                if (freshVideoFiles.length % 5 === 0) {
                  updateScanBanner(`Quét kênh: ${chName}`, basePct + spanPct * 0.5, `${freshVideoFiles.length} video`, 'RUNNING', true);
                }
                if (freshVideoFiles.length - lastCheckpoint >= 80) {
                  lastCheckpoint = freshVideoFiles.length;
                  await saveRollingCache();
                }
              }
            } else if (entry.kind === 'directory' && !IGNORE_DIRS.includes(entry.name.toLowerCase())) {
              const dirLow = entry.name.toLowerCase();
              const nextChannel = (dirLow === 'videos' || dirLow === 'shorts') ? parentFolder : entry.name;
              const nextPrefix = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
              await walkVideos(entry, nextChannel, nextPrefix, isShort || dirLow === 'shorts', basePct, spanPct);
            }
          }
        })(), 12000);
      } catch (e) {}
    }

    const totalTop = Math.max(1, topDirs.length);
    for (let i = 0; i < topDirs.length; i++) {
      if (abortScanRequested) break;
      const td = topDirs[i];
      const curPct = 25 + (i / totalTop) * 70;
      const stepSpan = 70 / totalTop;
      updateScanBanner(`Đang mở: ${td.name}`, curPct, `${freshVideoFiles.length} video`, 'RUNNING', true);
      await walkVideos(td, td.name, td.name, td.name.toLowerCase() === 'shorts', curPct, stepSpan);
    }

    updateScanBanner('Đang lưu dữ liệu...', 97, `${freshVideoFiles.length} video`, 'RUNNING', false);
    await saveRollingCache();

    let exported = false;
    if (!abortScanRequested) {
      exported = await exportManifestJsonToDrive(rootHandle, {
        updatedAt: new Date().toISOString(),
        videos: jsonVideos,
        thumbs: thRes.names,
        previews: prRes.names,
        avatars: avRes.names,
        actors: actorNames,
        tags: tgRes.names
      });
    }

    await loadWorkspace(rootHandle, 'CACHE');
    badge.textContent = badge.dataset.oldVer;
    updateScanBanner(
      abortScanRequested ? 'Đã dừng và lưu tạm' : (exported ? 'Quét xong & đã xuất JSON' : 'Quét hoàn tất'),
      100,
      `${freshVideoFiles.length} video`,
      'DONE'
    );
  } finally {
    isBackgroundScanning = false;
    abortScanRequested = false;
    await toggleScreenWakeLock(false);
  }
}

function parseFilmsCSV(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return {};
  const headers = parseCSVLine(lines[0]).map(h => h.replace(/^["'\s\uFEFF]+|["'\s]+$/g, '').toLowerCase());
  const map = {};
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);
    const row = {};
    headers.forEach((h, idx) => { row[h] = (cols[idx] || '').trim(); });
    if (row.ten_file) map[row.ten_file.toLowerCase()] = row;
  }
  return map;
}

function parseActorsCSV(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return;
  const headers = parseCSVLine(lines[0]).map(h => h.trim().toLowerCase());
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);
    const row = {};
    headers.forEach((h, idx) => { row[h] = (cols[idx] || '').trim(); });
    const mainName = row.ten_chinh || row.ten_dien_vien;
    if (!mainName) continue;
    const aliases = splitMultiTags(row.ten_khac);
    actorProfiles[mainName] = {
      name: mainName,
      aliases,
      country: row.quoc_gia || '',
      birth: row.nam_sinh || '',
      bio: row.mo_ta || ''
    };
    actorAliasMap[mainName.toLowerCase()] = mainName;
    aliases.forEach(al => { actorAliasMap[al.toLowerCase()] = mainName; });
  }
}

function parseTagsCSV(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return;
  const headers = parseCSVLine(lines[0]).map(h => h.trim().toLowerCase());
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);
    const row = {};
    headers.forEach((h, idx) => { row[h] = (cols[idx] || '').trim(); });
    const tName = row.ten_tag || row.tag || row.the_loai;
    if (!tName) continue;
    tagProfiles[tName.toLowerCase()] = { name: tName, bio: row.mo_ta || '' };
  }
}

function resolveActorName(rawName) {
  const low = rawName.toLowerCase();
  if (actorAliasMap[low]) return actorAliasMap[low];
  const parts = low.split(/\s+/);
  if (parts.length === 2) {
    const reversed = `${parts[1]} ${parts[0]}`;
    if (actorAliasMap[reversed]) return actorAliasMap[reversed];
  }
  return rawName;
}

function parseCSVLine(line) {
  const res = []; let cur = ''; let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      res.push(cur); cur = '';
    } else {
      cur += ch;
    }
  }
  res.push(cur);
  return res;
}

async function fillMissingMetadata() {
  const missing = allVideos.filter(v => !(v.thumbUrl && v.duration > 0));
  if (!missing.length) return;

  const tempVid = document.createElement('video');
  tempVid.muted = true; tempVid.playsInline = true; tempVid.preload = 'metadata';
  const canvas = document.createElement('canvas');
  canvas.width = 400; canvas.height = 225;
  const ctx = canvas.getContext('2d');

  for (let i = 0; i < missing.length; i++) {
    const vid = missing[i];
    while (isWatchingNow) {
      await new Promise(r => setTimeout(r, 800));
    }
    const pct = Math.round(((i + 1) / missing.length) * 100);
    updateScanBanner('Đang tạo ảnh bìa video mới...', pct, `${i + 1}/${missing.length}`);
    try {
      const file = await readFileSmart(vid.fileHandle);
      const url = URL.createObjectURL(file);
      await new Promise((resolve) => {
        tempVid.src = url;
        tempVid.onloadedmetadata = () => {
          if (!vid.duration) vid.duration = tempVid.duration || 0;
          if (!vid.quality) vid.quality = detectQualityLabel(tempVid.videoWidth, tempVid.videoHeight);
          if (!vid.thumbUrl) {
            tempVid.currentTime = Math.min(4, (vid.duration * 0.12) || 1);
          } else {
            URL.revokeObjectURL(url); resolve();
          }
        };
        tempVid.onseeked = () => {
          ctx.drawImage(tempVid, 0, 0, canvas.width, canvas.height);
          vid.autoThumb = canvas.toDataURL('image/jpeg', 0.68);
          vid.thumbUrl = vid.autoThumb;
          URL.revokeObjectURL(url);
          resolve();
        };
        tempVid.onerror = () => { URL.revokeObjectURL(url); resolve(); };
      });
      await saveVideoState(vid);
    } catch (e) {}
  }
  updateScanBanner('Hoàn tất tạo ảnh bìa', 100, `${missing.length} video`, 'DONE');
  if (!isWatchingNow) renderHome();
}

async function saveVideoState(vid) {
  await dbPut('videos', {
    fileName: vid.fileName,
    duration: vid.duration,
    quality: vid.quality || '',
    progress: vid.progress,
    liked: vid.liked,
    autoThumb: vid.autoThumb
  });
}
