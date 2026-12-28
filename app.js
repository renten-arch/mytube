let isWatchingNow = false;

function detectQualityLabel(w, h) {
  const shortSide = Math.min(w || 0, h || 0);
  if (shortSide >= 2160) return '4K';
  if (shortSide >= 1440) return '2K';
  if (shortSide >= 1080) return '1080p';
  if (shortSide >= 720) return '720p';
  if (shortSide > 0) return '480p';
  return '';
}

function renderQualityBadgeHtml(q) {
  if (!q) return '';
  const isHigh = /^(4K|2K|1080p|2160p|1440p)$/i.test(q);
  return `<span class="quality-badge ${isHigh ? 'hd-high' : ''}">${escapeHtml(q)}</span>`;
}

// --- Render Home (Channel Bar + Continue Watching + YouTube Grid) ---
function renderChannelBar() {
  const bar = document.getElementById('channelBar');
  if (!allVideos.length) { bar.style.display = 'none'; return; }
  bar.style.display = 'flex';

  const channels = [...new Set(allVideos.map(v => v.channel))].sort();
  let html = `<div class="ch-chip no-img ${activeChannel === 'ALL' ? 'active' : ''}" onclick="setChannel('ALL')">Tất cả</div>`;
  html += `<div class="ch-chip no-img ${activeChannel === 'NEW' ? 'active' : ''}" onclick="setChannel('NEW')">🆕 Mới</div>`;
  html += `<div class="ch-chip no-img ${activeChannel === 'SHORTS' ? 'active' : ''}" onclick="setChannel('SHORTS')">📱 Shorts</div>`;
  html += `<div class="ch-chip no-img ${activeChannel === 'LIBRARY' ? 'active' : ''}" onclick="setChannel('LIBRARY')">📚 Thư viện</div>`;
  html += `<div class="ch-chip no-img ${activeChannel === 'FAV' ? 'active' : ''}" onclick="setChannel('FAV')">❤️ Yêu thích</div>`;
  channels.forEach(ch => {
    const av = channelAvatars[ch.toLowerCase()];
    const iconHtml = av
      ? `<img src="${av}" alt="">`
      : `<span class="ch-initial">${escapeHtml(ch.charAt(0).toUpperCase())}</span>`;
    html += `<div class="ch-chip ${activeChannel === ch ? 'active' : ''}" onclick="setChannel('${escapeAttr(ch)}')">${iconHtml}${escapeHtml(ch)}</div>`;
  });
  bar.innerHTML = html;
}

let activeChannelTab = 'VIDEOS';
function setChannel(ch) {
  activeChannel = ch;
  activeChannelTab = 'VIDEOS';
  renderChannelBar();
  renderHome();
}
function switchChannelTab(tab) {
  activeChannelTab = tab;
  renderHome();
}

const BATCH_SIZE = 24;
let currentFilteredList = [];
let renderedCount = 0;
let lastRenderedChannelGroup = null;
let gridObserver = null;

function createLazyImgFromHandle(handle, className, fallbackText) {
  const wrap = document.createElement('div');
  wrap.className = className;
  wrap.textContent = fallbackText;
  if (handle) {
    const tryLoadImg = (attempt = 0) => {
      readFileSmart(handle).then(f => {
        const img = document.createElement('img');
        img.className = className;
        img.src = URL.createObjectURL(f);
        img.draggable = false;
        wrap.replaceWith(img);
      }).catch(() => {
        if (attempt < 2) {
          setTimeout(() => tryLoadImg(attempt + 1), attempt === 0 ? 450 : 1000);
        }
      });
    };
    tryLoadImg(0);
  }
  return wrap;
}

function buildActorWikiCard(canonicalName, showFilterBtn = true) {
  const prof = actorProfiles[canonicalName] || { name: canonicalName, aliases: [], country: '', birth: '', bio: '' };
  const photos = actorPhotoHandles[canonicalName.toLowerCase()] || { main: null, subs: [] };
  const validSubs = (photos.subs || []).filter(Boolean);
  const filmCount = allVideos.filter(v => v.actors.includes(canonicalName)).length;

  const card = document.createElement('div');
  card.className = 'wiki-card actor-layout';

  const leftCol = document.createElement('div');
  leftCol.className = 'wiki-left-actor';
  const mainVisual = createLazyImgFromHandle(photos.main, 'wiki-main-img', canonicalName.charAt(0).toUpperCase());
  leftCol.appendChild(mainVisual);

  const rightCol = document.createElement('div');
  rightCol.className = 'wiki-right-col';

  const metaParts = [prof.country, prof.birth ? `Năm sinh: ${prof.birth}` : '', `${filmCount} video`].filter(Boolean).join(' • ');
  rightCol.innerHTML = `
    <div class="wiki-title-row">
      <div>
        <div class="wiki-name">👤 ${escapeHtml(canonicalName)}</div>
        ${prof.aliases.length ? `<div class="wiki-aliases">Tên khác: ${escapeHtml(prof.aliases.join(', '))}</div>` : ''}
        <div class="wiki-meta">${escapeHtml(metaParts)}</div>
      </div>
      ${showFilterBtn ? `<button class="primary" onclick="filterByKeyword('${escapeAttr(canonicalName)}')">▶ Xem ${filmCount} phim</button>` : ''}
    </div>
  `;

  if (validSubs.length > 0) {
    const subGrid = document.createElement('div');
    subGrid.className = 'wiki-sub-grid';
    validSubs.forEach(subHandle => {
      const subEl = createLazyImgFromHandle(subHandle, 'wiki-sub-img', '+');
      subEl.onclick = () => {
        const curLeft = leftCol.firstElementChild;
        if (curLeft && curLeft.tagName === 'IMG' && subEl.tagName === 'IMG') {
          const tmp = curLeft.src;
          curLeft.src = subEl.src;
          subEl.src = tmp;
        }
      };
      subGrid.appendChild(subEl);
    });
    rightCol.appendChild(subGrid);
  }

  if (prof.bio) {
    const bioEl = document.createElement('div');
    bioEl.className = 'wiki-bio';
    bioEl.textContent = prof.bio;
    rightCol.appendChild(bioEl);
  }

  card.appendChild(leftCol);
  card.appendChild(rightCol);
  return card;
}

function buildTagWikiCard(tagName, showFilterBtn = true) {
  const low = tagName.toLowerCase();
  const prof = tagProfiles[low] || { name: tagName, bio: '' };
  const photoHandle = tagPhotoHandles[low] || null;
  const filmCount = allVideos.filter(v => v.genres.some(g => g.toLowerCase() === low)).length;

  const card = document.createElement('div');
  card.className = 'wiki-card tag-layout';

  const leftCol = document.createElement('div');
  leftCol.className = 'wiki-left-tag';
  leftCol.appendChild(createLazyImgFromHandle(photoHandle, 'wiki-tag-img', `#${tagName.charAt(0).toUpperCase()}`));

  const rightCol = document.createElement('div');
  rightCol.className = 'wiki-right-col';
  rightCol.innerHTML = `
    <div class="wiki-title-row">
      <div>
        <div class="wiki-name">#${escapeHtml(prof.name)}</div>
        <div class="wiki-meta">${filmCount} video gắn chủ đề này</div>
      </div>
      ${showFilterBtn ? `<button class="primary" onclick="filterByKeyword('${escapeAttr(prof.name)}')">▶ Xem ${filmCount} phim</button>` : ''}
    </div>
    <div class="wiki-bio">${escapeHtml(prof.bio || 'Chưa có mô tả chi tiết trong tệp tags.csv.')}</div>
  `;

  card.appendChild(leftCol);
  card.appendChild(rightCol);
  return card;
}

function filterByKeyword(kw) {
  activeChannel = 'ALL';
  searchQuery = kw;
  document.getElementById('searchInput').value = kw;
  renderChannelBar();
  renderHome();
}

function renderHome() {
  const q = searchQuery.toLowerCase().trim();
  const libBar = document.getElementById('libHeaderBar');
  const wikiBox = document.getElementById('wikiContainer');
  const grid = document.getElementById('videoGrid');

  libBar.classList.remove('open');
  wikiBox.innerHTML = '';
  grid.style.display = 'grid';

  const chProfileBar = document.getElementById('chProfileBar');
  chProfileBar.classList.remove('open');
  chProfileBar.innerHTML = '';

  const isSpecificChannel = !['ALL', 'NEW', 'SHORTS', 'FAV', 'LIBRARY'].includes(activeChannel);
  if (isSpecificChannel) {
    const chVideos = allVideos.filter(v => v.channel === activeChannel);
    const longCount = chVideos.filter(v => !v.isShort).length;
    const shortCount = chVideos.filter(v => v.isShort).length;
    const av = channelAvatars[activeChannel.toLowerCase()];
    const avHtml = av
      ? `<img class="ch-profile-av" src="${av}" alt="">`
      : `<div class="ch-profile-av">${escapeHtml(activeChannel.charAt(0).toUpperCase())}</div>`;

    if (longCount === 0 && shortCount > 0) activeChannelTab = 'SHORTS';

    chProfileBar.classList.add('open');
    chProfileBar.innerHTML = `
      <div class="ch-profile-top">
        ${avHtml}
        <div>
          <div style="font-size:1.15rem; font-weight:700; color:#fff;">${escapeHtml(activeChannel)}</div>
          <div style="font-size:0.8rem; color:var(--subtext); margin-top:2px;">${longCount} video • ${shortCount} Shorts</div>
        </div>
      </div>
      ${(longCount > 0 && shortCount > 0) ? `
        <div class="ch-profile-tabs">
          <button class="ch-tab-btn ${activeChannelTab === 'VIDEOS' ? 'active' : ''}" onclick="switchChannelTab('VIDEOS')">🎬 Video (${longCount})</button>
          <button class="ch-tab-btn ${activeChannelTab === 'SHORTS' ? 'active' : ''}" onclick="switchChannelTab('SHORTS')">📱 Shorts (${shortCount})</button>
        </div>
      ` : ''}
    `;
  }

  if (activeChannel === 'LIBRARY') {
    document.getElementById('cwSection').style.display = 'none';
    document.getElementById('newSection').style.display = 'none';
    document.getElementById('shortsSection').style.display = 'none';
    grid.style.display = 'none';
    libBar.classList.add('open');

    if (libSubTab === 'ACTORS') {
      const allActorNames = [...new Set([
        ...Object.keys(actorProfiles),
        ...allVideos.flatMap(v => v.actors)
      ])].sort((a, b) => a.localeCompare(b));

      const filteredActors = q
        ? allActorNames.filter(name => {
            if (name.toLowerCase().includes(q)) return true;
            const prof = actorProfiles[name];
            return prof && prof.aliases.some(al => al.toLowerCase().includes(q));
          })
        : allActorNames;

      if (!filteredActors.length) {
        wikiBox.innerHTML = '<div style="text-align:center;padding:40px;color:#aaa;">Không tìm thấy diễn viên nào khớp từ khóa.</div>';
        return;
      }
      filteredActors.forEach(name => wikiBox.appendChild(buildActorWikiCard(name, true)));
    } else {
      const allTagNames = [...new Set([
        ...Object.values(tagProfiles).map(t => t.name),
        ...allVideos.flatMap(v => v.genres)
      ])].sort((a, b) => a.localeCompare(b));

      const filteredTags = q
        ? allTagNames.filter(t => t.toLowerCase().includes(q))
        : allTagNames;

      if (!filteredTags.length) {
        wikiBox.innerHTML = '<div style="text-align:center;padding:40px;color:#aaa;">Không tìm thấy chủ đề (Tag) nào khớp từ khóa.</div>';
        return;
      }
      filteredTags.forEach(t => wikiBox.appendChild(buildTagWikiCard(t, true)));
    }
    return;
  }

  const stripAccents = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const cleanQ = stripAccents(q);

  if (q && !hasActiveAdvFilter()) {
    const allActorKeys = [...new Set([...Object.keys(actorProfiles), ...allVideos.flatMap(v => v.actors)])];
    const matchedActor = actorAliasMap[q]
      || allActorKeys.find(k => k.toLowerCase() === q || stripAccents(k) === cleanQ)
      || Object.keys(actorAliasMap).find(al => stripAccents(al) === cleanQ && actorAliasMap[al]) && actorAliasMap[Object.keys(actorAliasMap).find(al => stripAccents(al) === cleanQ)];

    if (matchedActor) {
      wikiBox.appendChild(buildActorWikiCard(matchedActor, false));
    } else {
      const allTagObjs = Object.values(tagProfiles);
      const matchedTagObj = tagProfiles[q] || allTagObjs.find(t => stripAccents(t.name) === cleanQ);
      const matchedTagName = matchedTagObj
        ? matchedTagObj.name
        : allVideos.flatMap(v => v.genres).find(g => g.toLowerCase() === q || stripAccents(g) === cleanQ);
      if (matchedTagName) {
        wikiBox.appendChild(buildTagWikiCard(matchedTagName, false));
      }
    }
  }

  const isSearchingOrAdv = Boolean(q) || hasActiveAdvFilter();

  const cwSec = document.getElementById('cwSection');
  const cwRow = document.getElementById('cwRow');
  const inProgress = allVideos.filter(v => !v.isShort && v.progress > 3 && (v.duration === 0 || (v.progress / v.duration) < 0.9));
  if (inProgress.length && activeChannel === 'ALL' && !isSearchingOrAdv) {
    cwSec.style.display = 'block';
    cwRow.innerHTML = '';
    inProgress.slice(0, 12).forEach((vid) => {
      const pct = vid.duration > 0 ? Math.min(100, (vid.progress / vid.duration) * 100) : 5;
      const item = document.createElement('div');
      item.className = 'cw-card';
      item.innerHTML = `
        <div class="thumb-wrap">
          <img data-vfile="${escapeAttr(vid.fileName)}" src="${vid.thumbUrl || ''}" alt="" draggable="false" />
          ${renderQualityBadgeHtml(vid.quality)}
          <span class="duration-badge">${formatTime(vid.duration)}</span>
          <div class="progress-bar-bg"><div class="progress-bar-fill" style="width:${pct}%"></div></div>
        </div>
        <div class="yt-title">${escapeHtml(vid.title)}</div>
      `;
      const imgEl = item.querySelector('img');
      if (!vid.thumbUrl && vid.thumbHandle) {
        enqueueThumbLoad(vid.thumbHandle, imgEl, null, 0, vid);
      }
      item.onclick = () => { stopActivePreview(); openWatchPage(vid, inProgress); };
      cwRow.appendChild(item);
    });
  } else {
    cwSec.style.display = 'none';
  }

  const newSec = document.getElementById('newSection');
  const newRow = document.getElementById('newRow');
  const allNewVideos = allVideos.filter(v => !v.isShort && v.progress === 0);

  if (allNewVideos.length && activeChannel === 'ALL' && !isSearchingOrAdv) {
    newSec.style.display = 'block';
    document.getElementById('seeAllNewBtn').textContent = `Xem tất cả (${allNewVideos.length})`;
    newRow.innerHTML = '';

    allNewVideos.slice(0, 20).forEach(vid => {
      const item = document.createElement('div');
      item.className = 'new-card';
      item.innerHTML = `
        <div class="thumb-wrap">
          <img data-vfile="${escapeAttr(vid.fileName)}" src="${vid.thumbUrl || ''}" alt="" draggable="false" />
          <span class="new-badge">NEW</span>
          ${renderQualityBadgeHtml(vid.quality)}
          <span class="duration-badge">${formatTime(vid.duration)}</span>
        </div>
        <div class="yt-title">${escapeHtml(vid.title)}</div>
        <div class="yt-channel" style="margin-top:-2px;">${escapeHtml(vid.channel)}</div>
      `;
      const thumbWrap = item.querySelector('.thumb-wrap');
      const imgEl = item.querySelector('img');
      if (!vid.thumbUrl && vid.thumbHandle) {
        enqueueThumbLoad(vid.thumbHandle, imgEl, null, 0, vid);
      }
      thumbWrap.onclick = (e) => {
        e.stopPropagation();
        activePreviewThumb === thumbWrap ? stopActivePreview() : runPreviewOnElement(thumbWrap, vid);
      };
      item.querySelector('.yt-title').onclick = () => { stopActivePreview(); openWatchPage(vid, allNewVideos); };
      item.querySelector('.yt-channel').onclick = (e) => { e.stopPropagation(); stopActivePreview(); setChannel(vid.channel); };
      newRow.appendChild(item);
    });
  } else {
    newSec.style.display = 'none';
  }

  let matchedAll = allVideos.filter(v => {
    if (hasActiveAdvFilter()) return matchAdvancedFilter(v);
    if (activeChannel === 'SHORTS' && !v.isShort) return false;
    if (isSpecificChannel) {
      if (v.channel !== activeChannel) return false;
      if (activeChannelTab === 'SHORTS' ? !v.isShort : v.isShort) return false;
    } else if (activeChannel === 'ALL' && !q) {
      if (v.isShort) return false;
    }
    if (activeChannel === 'NEW' && (v.isShort || v.progress !== 0)) return false;
    if (activeChannel === 'FAV' && !v.liked) return false;

    if (!q) return true;
    return matchSmartTokens(v, q);
  });

  const shortsSec = document.getElementById('shortsSection');
  const shortsRow = document.getElementById('shortsRow');
  const shortsTitleSpan = shortsSec.querySelector('.section-title span');
  const seeAllShortsBtn = document.getElementById('seeAllShortsBtn');

  let shortsToShow = [];
  if (isSearchingOrAdv) {
    shortsToShow = matchedAll.filter(v => v.isShort);
    shortsTitleSpan.textContent = `📱 Shorts khớp kết quả (${shortsToShow.length})`;
    seeAllShortsBtn.style.display = 'none';
  } else if (activeChannel === 'ALL') {
    shortsToShow = allVideos
      .filter(v => v.isShort)
      .sort((a, b) => (a.progress === 0 ? 0 : 1) - (b.progress === 0 ? 0 : 1));
    shortsTitleSpan.textContent = '📱 Shorts';
    seeAllShortsBtn.style.display = 'inline-block';
    seeAllShortsBtn.textContent = `Xem tất cả (${shortsToShow.length})`;
  }

  if (shortsToShow.length > 0) {
    shortsSec.style.display = 'block';
    shortsRow.innerHTML = '';
    const sliceLimit = isSearchingOrAdv ? shortsToShow.length : 20;

    shortsToShow.slice(0, sliceLimit).forEach((vid, idx) => {
      const item = document.createElement('div');
      item.className = 'short-card';
      item.innerHTML = `
        <div class="short-thumb-wrap">
          <img data-vfile="${escapeAttr(vid.fileName)}" src="${vid.thumbUrl || ''}" alt="" draggable="false" />
          ${vid.progress === 0 ? `<span class="new-badge">NEW</span>` : ''}
          ${renderQualityBadgeHtml(vid.quality)}
          <span class="duration-badge">${formatTime(vid.duration)}</span>
        </div>
        <div class="yt-title" style="font-size:0.84rem;">${escapeHtml(vid.title)}</div>
      `;
      const imgEl = item.querySelector('img');
      if (!vid.thumbUrl && vid.thumbHandle) {
        enqueueThumbLoad(vid.thumbHandle, imgEl, null, 0, vid);
      }
      item.onclick = () => { stopActivePreview(); openShortsPlayer(shortsToShow, idx); };
      shortsRow.appendChild(item);
    });
  } else {
    shortsSec.style.display = 'none';
  }

  const isViewingShortsGrid = (!isSearchingOrAdv) && ((activeChannel === 'SHORTS') || (isSpecificChannel && activeChannelTab === 'SHORTS'));
  if (isViewingShortsGrid) {
    grid.classList.add('shorts-mode');
  } else {
    grid.classList.remove('shorts-mode');
  }

  let list = isSearchingOrAdv ? matchedAll.filter(v => !v.isShort) : matchedAll;

  list.sort((a, b) => {
    if (sortMode === 'dur_desc') {
      const aNew = a.progress === 0 ? 0 : 1;
      const bNew = b.progress === 0 ? 0 : 1;
      if (aNew !== bNew) return aNew - bNew;
      return (b.duration || 0) - (a.duration || 0);
    }
    if (sortMode === 'dur_asc') {
      const aNew = a.progress === 0 ? 0 : 1;
      const bNew = b.progress === 0 ? 0 : 1;
      if (aNew !== bNew) return aNew - bNew;
      return (a.duration || 0) - (b.duration || 0);
    }
    const chCmp = a.channel.localeCompare(b.channel, undefined, { numeric: true });
    if (chCmp !== 0) return chCmp;

    const aNew = a.progress === 0 ? 0 : 1;
    const bNew = b.progress === 0 ? 0 : 1;
    if (aNew !== bNew) return aNew - bNew;

    return a.title.localeCompare(b.title, undefined, { numeric: true });
  });

  currentFilteredList = list;
  renderedCount = 0;
  lastRenderedChannelGroup = null;
  grid.innerHTML = '';

  if (gridObserver) gridObserver.disconnect();
  const isHomeChannelShelves = (sortMode === 'channel' && activeChannel === 'ALL' && !q && !hasActiveAdvFilter());
  if (isHomeChannelShelves) {
    const channelGroups = new Map();
    list.forEach(v => {
      if (!channelGroups.has(v.channel)) channelGroups.set(v.channel, []);
      channelGroups.get(v.channel).push(v);
    });

    channelGroups.forEach((chVids, chName) => {
      const shelf = document.createElement('div');
      shelf.className = 'channel-shelf';

      const av = channelAvatars[chName.toLowerCase()];
      const avHtml = av
        ? `<img class="yt-avatar" style="width:28px;height:28px;" src="${av}" alt="" draggable="false">`
        : `<div class="yt-avatar" style="width:28px;height:28px;font-size:0.82rem;">${escapeHtml(chName.charAt(0).toUpperCase())}</div>`;

      const head = document.createElement('div');
      head.className = 'channel-shelf-head';
      head.innerHTML = `
        <div class="channel-shelf-title">
          ${avHtml}
          <span>${escapeHtml(chName)}</span>
        </div>
        <button class="see-all-btn">Xem tất cả (${chVids.length})</button>
      `;
      head.querySelector('.channel-shelf-title').onclick = () => setChannel(chName);
      head.querySelector('.see-all-btn').onclick = () => setChannel(chName);

      const row = document.createElement('div');
      row.className = 'new-row';

      chVids.slice(0, 20).forEach(vid => {
        const pct = vid.duration > 0 ? Math.min(100, (vid.progress / vid.duration) * 100) : 0;
        const isNew = vid.progress === 0;
        const item = document.createElement('div');
        item.className = 'new-card';
        item.innerHTML = `
          <div class="thumb-wrap">
            <img data-vfile="${escapeAttr(vid.fileName)}" src="${vid.thumbUrl || ''}" alt="" draggable="false" />
            ${isNew ? `<span class="new-badge">NEW</span>` : ''}
            ${renderQualityBadgeHtml(vid.quality)}
            <span class="duration-badge">${formatTime(vid.duration)}</span>
            <div class="progress-bar-bg"><div class="progress-bar-fill" style="width:${pct}%"></div></div>
          </div>
          <div class="yt-title">${escapeHtml(vid.title)}</div>
        `;
        const thumbWrap = item.querySelector('.thumb-wrap');
        const imgEl = item.querySelector('img');
        if (!vid.thumbUrl && vid.thumbHandle) {
          enqueueThumbLoad(vid.thumbHandle, imgEl, null, 0, vid);
        }
        thumbWrap.onclick = (e) => {
          e.stopPropagation();
          activePreviewThumb === thumbWrap ? stopActivePreview() : runPreviewOnElement(thumbWrap, vid);
        };
        item.querySelector('.yt-title').onclick = () => { stopActivePreview(); openWatchPage(vid, chVids); };
        row.appendChild(item);
      });

      enableMouseHorizontalScroll(row);
      shelf.appendChild(head);
      shelf.appendChild(row);
      grid.appendChild(shelf);
    });
    return;
  }
  appendNextBatch();
}
let activePreviewThumb = null;

function appendNextBatch() {
  const grid = document.getElementById('videoGrid');
  const oldSentinel = document.getElementById('scrollSentinel');
  if (oldSentinel) oldSentinel.remove();

  const nextSlice = currentFilteredList.slice(renderedCount, renderedCount + BATCH_SIZE);
  if (!nextSlice.length) return;

  const frag = document.createDocumentFragment();
  const showGroupHeaders = (sortMode === 'channel' && activeChannel === 'ALL' && !searchQuery.trim());

// === Đoạn thay thế ===
  const channelCountsMap = new Map();
  if (showGroupHeaders) {
    for (const v of currentFilteredList) {
      channelCountsMap.set(v.channel, (channelCountsMap.get(v.channel) || 0) + 1);
    }
  }

  nextSlice.forEach((vid) => {
    if (showGroupHeaders) {
      if (vid.channel !== lastRenderedChannelGroup) {
        lastRenderedChannelGroup = vid.channel;
        const headerEl = document.createElement('div');
        headerEl.className = 'channel-group-header';
        const av = channelAvatars[vid.channel.toLowerCase()];
        const avHtml = av
          ? `<img class="yt-avatar" style="width:26px;height:26px;" src="${av}" alt="" draggable="false">`
          : `<div class="yt-avatar" style="width:26px;height:26px;font-size:0.78rem;">${escapeHtml(vid.channel.charAt(0).toUpperCase())}</div>`;
        const countInCh = channelCountsMap.get(vid.channel) || 0;
        headerEl.innerHTML = `${avHtml}<span>${escapeHtml(vid.channel)}</span><span class="channel-group-count">${countInCh}</span>`;
        headerEl.onclick = () => setChannel(vid.channel);
        frag.appendChild(headerEl);
      }
    }
    const card = document.createElement('div');
    card.className = 'card';
    card.dataset.file = vid.fileName;
    if (selectedFiles.has(vid.fileName)) card.classList.add('selected');

    const pct = vid.duration > 0 ? Math.min(100, (vid.progress / vid.duration) * 100) : 0;
    const isNew = vid.progress === 0;
    const av = channelAvatars[vid.channel.toLowerCase()];
    const avatarHtml = av
      ? `<img class="yt-avatar" src="${av}" alt="" draggable="false">`
      : `<div class="yt-avatar">${escapeHtml(vid.channel.charAt(0).toUpperCase())}</div>`;

    const wrapClass = vid.isShort ? 'short-thumb-wrap' : 'thumb-wrap';

    card.innerHTML = `
      <div class="${wrapClass}">
        <img data-vfile="${escapeAttr(vid.fileName)}" src="${vid.thumbUrl || ''}" alt="" loading="lazy" draggable="false" />
        <div class="select-check">✓</div>
        ${isNew ? `<span class="new-badge">NEW</span>` : ''}
        ${renderQualityBadgeHtml(vid.quality)}
        <span class="duration-badge">${formatTime(vid.duration)}</span>
        ${vid.isShort ? '' : `<div class="progress-bar-bg"><div class="progress-bar-fill" style="width:${pct}%"></div></div>`}
      </div>
      <div class="yt-meta">
        ${avatarHtml}
        <div class="yt-text">
          <div class="yt-title">${escapeHtml(vid.title)}</div>
          <div class="yt-channel">${escapeHtml(vid.channel)}</div>
        </div>
      </div>
    `;
    if (!vid.thumbUrl && vid.thumbHandle) {
      const imgEl = card.querySelector(`.${wrapClass} img`);
      enqueueThumbLoad(vid.thumbHandle, imgEl, null, 0, vid);
    }

    let holdSelectTimer = null;
    let justTriggeredHold = false;

    const startHold = () => {
      if (isSelectMode) return;
      holdSelectTimer = setTimeout(() => {
        justTriggeredHold = true;
        if (navigator.vibrate) navigator.vibrate(30);
        setSelectMode(true);
        toggleSelectVideo(vid.fileName, card);
      }, 450);
    };
    const cancelHold = () => clearTimeout(holdSelectTimer);

    card.addEventListener('contextmenu', (e) => e.preventDefault());
    card.addEventListener('dragstart', (e) => e.preventDefault());
    card.addEventListener('touchstart', startHold, { passive: true });
    card.addEventListener('touchmove', cancelHold, { passive: true });
    card.addEventListener('touchend', cancelHold);
    card.addEventListener('mousedown', (e) => { if (e.button === 0) startHold(); });
    card.addEventListener('mouseleave', cancelHold);
    card.addEventListener('mouseup', cancelHold);

    card.onclick = (e) => {
      if (justTriggeredHold) {
        justTriggeredHold = false;
        e.stopPropagation();
        return;
      }
      if (isSelectMode) {
        e.stopPropagation();
        toggleSelectVideo(vid.fileName, card);
      }
    };

    const thumbWrap = card.querySelector(`.${wrapClass}`);
    thumbWrap.onclick = (e) => {
      if (isSelectMode || justTriggeredHold) return;
      e.stopPropagation();
      if (vid.isShort) {
        const shortList = currentFilteredList.filter(v => v.isShort);
        const sIdx = shortList.findIndex(v => v.fileName === vid.fileName);
        openShortsPlayer(shortList, Math.max(0, sIdx));
        return;
      }
      if (activePreviewThumb === thumbWrap) {
        stopActivePreview();
      } else {
        runPreviewOnElement(thumbWrap, vid);
      }
    };

    card.querySelector('.yt-channel').onclick = (e) => {
      if (isSelectMode || justTriggeredHold) return;
      e.stopPropagation();
      stopActivePreview();
      setChannel(vid.channel);
    };

    card.querySelector('.yt-meta').onclick = () => {
      if (isSelectMode || justTriggeredHold) return;
      stopActivePreview();
      if (vid.isShort) {
        const shortList = currentFilteredList.filter(v => v.isShort);
        const sIdx = shortList.findIndex(v => v.fileName === vid.fileName);
        openShortsPlayer(shortList, Math.max(0, sIdx));
      } else {
        openWatchPage(vid);
      }
    };

    frag.appendChild(card);
  });

  grid.appendChild(frag);
  renderedCount += nextSlice.length;

  if (renderedCount < currentFilteredList.length) {
    const sentinel = document.createElement('div');
    sentinel.id = 'scrollSentinel';
    sentinel.style.height = '20px';
    grid.after(sentinel);

    gridObserver = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) {
        gridObserver.disconnect();
        appendNextBatch();
      }
    }, { rootMargin: '400px' });
    gridObserver.observe(sentinel);
  }
}

const previewVideo = document.createElement('video');
previewVideo.muted = true; previewVideo.playsInline = true; previewVideo.preload = 'metadata';
previewVideo.setAttribute('draggable', 'false');
let previewInterval = null, previewUrl = null;

async function runPreviewOnElement(container, vid) {
  if (vid && vid.isShort) return;
  stopActivePreview();
  activePreviewThumb = container;

  const badge = document.createElement('span');
  badge.className = 'preview-badge';
  badge.textContent = '⏳ Đang tải...';
  container.appendChild(badge);

  const pHandle = previewMap[normNFC(vid.baseName)];
  if (pHandle && typeof pHandle !== 'string') {
    try {
      const pFile = await readFileSmart(pHandle);
      if (activePreviewThumb !== container) return;
      previewUrl = URL.createObjectURL(pFile);
      const img = document.createElement('img');
      img.className = 'preview-webp';
      img.setAttribute('draggable', 'false');
      img.src = previewUrl;
      img.onload = () => { badge.textContent = '▶ XEM TRƯỚC'; };
      container.appendChild(img);
      return;
    } catch (e) {}
  }

  try {
    const file = await readFileSmart(vid.fileHandle);
    if (activePreviewThumb !== container) return;
    previewUrl = URL.createObjectURL(file);
    previewVideo.src = previewUrl;
    container.appendChild(previewVideo);

    previewVideo.onloadeddata = () => { badge.textContent = '▶ XEM TRƯỚC'; };
    previewVideo.onloadedmetadata = () => {
      const dur = previewVideo.duration || 10;
      previewVideo.currentTime = dur * 0.15;
      previewVideo.play().catch(() => {});
    };
    previewVideo.onerror = () => { badge.textContent = '⚠️ Lỗi định dạng'; };
  } catch (e) {
    badge.textContent = '⚠️ Không đọc được';
  }
}

function stopActivePreview() {
  activePreviewThumb = null;
  clearInterval(previewInterval);
  previewVideo.pause(); previewVideo.removeAttribute('src');
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
  document.querySelectorAll('.preview-badge, .preview-webp').forEach(el => el.remove());
  if (previewVideo.parentNode) previewVideo.parentNode.removeChild(previewVideo);
}
// --- Watch Page (YouTube Layout + Smart Recommendations) ---
const watchPage = document.getElementById('watchPage');
const videoStage = document.getElementById('videoStage');
const mainVideo = document.getElementById('mainVideo');
const seekHud = document.getElementById('seekHud');
const playerOverlay = document.getElementById('playerOverlay');
const seekSlider = document.getElementById('seekSlider');
const timeDisplay = document.getElementById('timeDisplay');
const playPauseBtn = document.getElementById('playPauseBtn');
const muteBtn = document.getElementById('muteBtn');
const nextEpBtn = document.getElementById('nextEpBtn');
const errorBox = document.getElementById('errorBox');

let isUserMuted = localStorage.getItem('mytube_muted') !== 'false';
mainVideo.muted = isUserMuted;
muteBtn.textContent = isUserMuted ? '🔇' : '🔊';

function applyMuteState(muted, reasonText = '') {
  isUserMuted = muted;
  mainVideo.muted = muted;
  muteBtn.textContent = muted ? '🔇' : '🔊';
  if (reasonText) showHud(reasonText);
}

muteBtn.onclick = (e) => {
  e.stopPropagation();
  const nextMuted = !isUserMuted;
  localStorage.setItem('mytube_muted', nextMuted);
  applyMuteState(nextMuted, nextMuted ? '🔇 Đã tắt tiếng (Phát nền)' : '🔊 Đã bật tiếng');
  showOverlay();
};

// --- Tự động bật tiếng khi kết nối tai nghe ---
let wasHeadphoneConnected = false;
let lastDeviceChangeTime = 0;

async function checkHeadphoneAndAutoUnmute() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audioOutputs = devices.filter(d => d.kind === 'audiooutput');
    const hasHeadphone = audioOutputs.length > 1 || audioOutputs.some(d => {
      const label = (d.label || '').toLowerCase();
      return /headphone|headset|bluetooth|earbud|airpods|buds|usb|dac|dongle/.test(label);
    });

    if (hasHeadphone && !wasHeadphoneConnected) {
      wasHeadphoneConnected = true;
      if (!document.hidden && isUserMuted) {
        applyMuteState(false, '🎧 Đã kết nối tai nghe — Tự bật tiếng');
      }
    } else if (!hasHeadphone && wasHeadphoneConnected) {
      wasHeadphoneConnected = false;
      if (!isUserMuted) {
        applyMuteState(true, '🔇 Đã tháo tai nghe — Tự tắt tiếng');
      }
    }
  } catch (e) {}
}

if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
  navigator.mediaDevices.addEventListener('devicechange', () => {
    lastDeviceChangeTime = Date.now();
    checkHeadphoneAndAutoUnmute();
  });
}

mainVideo.addEventListener('pause', () => {
  if (Date.now() - lastDeviceChangeTime < 1500 && !isUserMuted) {
    applyMuteState(true, '🔇 Đã ngắt tai nghe — Tự tắt tiếng');
    mainVideo.play().catch(() => {});
  }
});

checkHeadphoneAndAutoUnmute();

let currentVid = null, currentUrl = null, seriesList = [], activeQueue = [], relatedTopList = [];
let lastSaveTime = 0, overlayTimer = null, hudTimer = null, resumeFileName = null;
let isRestoringProgress = false;

let overlayDepth = 0;
let isProgrammaticBack = false;

function pushOverlayHistoryState(tagName) {
  try {
    overlayDepth++;
    history.pushState({ overlay: tagName, depth: overlayDepth }, '');
  } catch (e) {}
}

function popOverlayHistoryIfNeeded(fromPopState) {
  if (!fromPopState && overlayDepth > 0) {
    overlayDepth--;
    isProgrammaticBack = true;
    try { history.back(); } catch (e) { isProgrammaticBack = false; }
  } else if (fromPopState && overlayDepth > 0) {
    overlayDepth--;
  }
}

function resetVideoElement() {
  mainVideo.pause();
  mainVideo.removeAttribute('src');
  mainVideo.load();
  if (currentUrl) {
    URL.revokeObjectURL(currentUrl);
    currentUrl = null;
  }
  seekSlider.value = 0;
  timeDisplay.textContent = '00:00 / 00:00';
}

async function openWatchPage(vid, customQueue = null) {
  isWatchingNow = true;
  isRestoringProgress = true;
  currentVid = vid;
  if (customQueue !== null) activeQueue = customQueue;
  resetVideoElement();
  if (!isSpeedLocked) unlockSpeed(true);
  setTouchLock(false);
  errorBox.style.display = 'none';
  document.getElementById('descBox').classList.remove('expanded');

  if (!watchPage.classList.contains('open')) {
    pushOverlayHistoryState('watch');
  }
  watchPage.classList.add('open');
  watchPage.scrollTop = 0;
  showOverlay();
  showHud('Đang tải video... 0%');

  document.getElementById('watchTitle').textContent = vid.title + (vid.episode ? ` [${vid.episode}]` : '');
  document.getElementById('watchChName').textContent = vid.channel;
  const subParts = [vid.year, vid.country, vid.director ? `Đạo diễn: ${vid.director}` : ''].filter(Boolean);
  document.getElementById('watchSubInfo').textContent = subParts.join(' • ');

  const chAv = channelAvatars[vid.channel.toLowerCase()];
  const watchChAvatar = document.getElementById('watchChAvatar');
  if (chAv) {
    watchChAvatar.outerHTML = `<img class="yt-avatar" id="watchChAvatar" src="${chAv}" alt="">`;
  } else {
    watchChAvatar.outerHTML = `<div class="yt-avatar" id="watchChAvatar">${escapeHtml(vid.channel.charAt(0).toUpperCase())}</div>`;
  }

  document.getElementById('watchChannelBtn').onclick = () => { closeWatchPage(); setChannel(vid.channel); };
  updateFavBtnUI();

  document.getElementById('descPreview').textContent = vid.desc
    ? vid.desc.slice(0, 75) + (vid.desc.length > 75 ? '...' : '')
    : 'Chạm để xem mô tả, diễn viên & thể loại...';

  let detailsHtml = '';
  if (vid.desc) detailsHtml += `<div>${escapeHtml(vid.desc)}</div>`;
  if (vid.actors.length) {
    detailsHtml += `<div><div style="color:var(--subtext);font-size:0.78rem;">Diễn viên:</div>` +
      vid.actors.map(a => `<span class="tag-pill actor" onclick="filterFromWatch('${escapeAttr(a)}')">${escapeHtml(a)}</span>`).join('') + `</div>`;
  }
  if (vid.genres.length) {
    detailsHtml += `<div><div style="color:var(--subtext);font-size:0.78rem;">Thể loại:</div>` +
      vid.genres.map(g => `<span class="tag-pill" onclick="filterFromWatch('${escapeAttr(g)}')">#${escapeHtml(g)}</span>`).join('') + `</div>`;
  }
  document.getElementById('descDetails').innerHTML = detailsHtml || '<div style="color:var(--subtext)">Chưa có thông tin bổ sung.</div>';

  const plBox = document.getElementById('playlistBox');
  const plItems = document.getElementById('playlistItems');
  if (vid.series) {
    seriesList = allVideos
      .filter(v => v.series.toLowerCase() === vid.series.toLowerCase())
      .sort((a, b) => (a.episode || a.title).localeCompare(b.episode || b.title, undefined, { numeric: true }));
  } else {
    seriesList = [];
  }

  if (seriesList.length > 1) {
    plBox.style.display = 'block';
    document.getElementById('playlistTitle').textContent = `${vid.series} (${seriesList.length} tập)`;
    plItems.innerHTML = '';
    seriesList.forEach(ep => {
      const row = document.createElement('div');
      row.className = 'ep-item' + (ep.fileName === vid.fileName ? ' active' : '');
      row.innerHTML = `
        <div class="ep-thumb-wrap">
          <img class="ep-thumb" src="${ep.thumbUrl || ''}" alt="" loading="lazy">
          <span class="ep-dur">${formatTime(ep.duration)}</span>
        </div>
        <div class="ep-info">
          <div class="ep-name">${ep.episode ? escapeHtml(ep.episode) + ' - ' : ''}${escapeHtml(ep.title)}</div>
          <div class="ep-sub">${escapeHtml(ep.channel)}</div>
        </div>
      `;
      row.onclick = () => openWatchPage(ep, seriesList);
      plItems.appendChild(row);
    });
  } else {
    plBox.style.display = 'none';
  }

  renderRelatedVideos(vid);
  const nextCand = getNextAutoplayVideo();
  nextEpBtn.style.display = nextCand ? 'inline-block' : 'none';

  try {
    const file = await readFileSmart(vid.fileHandle);
    if (currentVid !== vid) return;

    const RAM_BUFFER_LIMIT = 300 * 1024 * 1024;
    if (file.size <= RAM_BUFFER_LIMIT) {
      const reader = file.stream().getReader();
      const chunks = [];
      let loadedBytes = 0;
      const totalBytes = Math.max(1, file.size);

      while (true) {
        const { done, value } = await reader.read();
        if (currentVid !== vid) { reader.cancel().catch(() => {}); return; }
        if (done) break;
        chunks.push(value);
        loadedBytes += value.byteLength;
        const pct = Math.min(99, Math.round((loadedBytes / totalBytes) * 100));
        seekHud.textContent = `Đang tải video... ${pct}%`;
        seekHud.style.display = 'block';
      }

      const memBlob = new Blob(chunks, { type: file.type || 'video/mp4' });
      currentUrl = URL.createObjectURL(memBlob);
    } else {
      currentUrl = URL.createObjectURL(file);
    }

    mainVideo.muted = isUserMuted;
    mainVideo.src = currentUrl;

    mainVideo.onloadedmetadata = () => {
      if (currentVid !== vid) return;
      vid.duration = mainVideo.duration;
      const detQ = detectQualityLabel(mainVideo.videoWidth, mainVideo.videoHeight);
      if (detQ && vid.quality !== detQ) { vid.quality = detQ; saveVideoState(vid); }
      seekSlider.max = mainVideo.duration;

      if (vid.progress > 1 && vid.progress < vid.duration - 5) {
        mainVideo.currentTime = vid.progress;
        showHud(`Tiếp tục từ ${formatTime(vid.progress)}`);
      } else {
        seekHud.style.display = 'none';
        if (vid.progress === 0) {
          vid.progress = 1;
          saveVideoState(vid);
        }
      }
      isRestoringProgress = false;
      if (isSpeedLocked && lockedPlaybackRate > 1.0) {
        setPlaybackSpeed(lockedPlaybackRate, true, '');
      }

      checkHeadphoneAndAutoUnmute();
      mainVideo.play().catch(() => {});
      playPauseBtn.textContent = '⏸';
    };
  } catch (e) {
    resumeFileName = vid.fileName;
    document.getElementById('errorMsg').textContent = 'Không đọc được tệp video.';
    errorBox.style.display = 'flex';
  }
}

function renderRelatedVideos(cur) {
  const relBox = document.getElementById('relatedBox');
  const relItems = document.getElementById('relatedItems');
  const scored = [];

  allVideos.forEach(v => {
    if (v.fileName === cur.fileName) return;
    let score = 0;

    if (cur.series && v.series && v.series.toLowerCase() === cur.series.toLowerCase()) {
      if (seriesList.length > 1) return;
      score += 100;
    }
    if (cur.channel && v.channel && v.channel.toLowerCase() === cur.channel.toLowerCase()) {
      score += 50;
    }
    const sharedActors = v.actors.filter(a => cur.actors.includes(a));
    const sharedGenres = v.genres.filter(g => cur.genres.includes(g));
    if (sharedActors.length > 0) score += sharedActors.length * 20;
    if (sharedGenres.length > 0) score += sharedGenres.length * 10;

    if (score > 0) scored.push({ vid: v, score });
  });

  scored.sort((a, b) => b.score - a.score);
  relatedTopList = scored.slice(0, 15).map(item => item.vid);

  if (!relatedTopList.length) {
    relBox.style.display = 'none';
    return;
  }

  relBox.style.display = 'block';
  relItems.innerHTML = '';
  relatedTopList.forEach((vid) => {
    const row = document.createElement('div');
    row.className = 'ep-item';
    row.innerHTML = `
      <div class="ep-thumb-wrap">
        <img class="ep-thumb" src="${vid.thumbUrl || ''}" alt="" loading="lazy">
        <span class="ep-dur">${formatTime(vid.duration)}</span>
      </div>
      <div class="ep-info">
        <div class="ep-name">${escapeHtml(vid.title)}</div>
        <div class="ep-sub">${escapeHtml(vid.channel)}</div>
      </div>
    `;
    if (!vid.thumbUrl && vid.thumbHandle) {
      readFileSmart(vid.thumbHandle).then(f => {
        vid.thumbUrl = URL.createObjectURL(f);
        const imgEl = row.querySelector('img');
        if (imgEl) imgEl.src = vid.thumbUrl;
      }).catch(() => {});
    }
    row.onclick = () => openWatchPage(vid, []);
    relItems.appendChild(row);
  });
}

function filterFromWatch(keyword) {
  closeWatchPage();
  document.getElementById('searchInput').value = keyword;
  searchQuery = keyword;
  renderHome();
}

function updateFavBtnUI() {
  const btn = document.getElementById('watchFavBtn');
  if (!currentVid) return;
  btn.className = 'fav-btn' + (currentVid.liked ? ' liked' : '');
  btn.textContent = currentVid.liked ? '❤️ Đã thích' : '🤍 Thích';
}

document.getElementById('watchFavBtn').onclick = async () => {
  if (!currentVid) return;
  currentVid.liked = !currentVid.liked;
  updateFavBtnUI();
  await saveVideoState(currentVid);
};

document.getElementById('descBox').onclick = (e) => {
  if (e.target.classList.contains('tag-pill')) return;
  document.getElementById('descBox').classList.toggle('expanded');
};

function getNextAutoplayVideo() {
  if (!currentVid) return null;
  if (seriesList.length > 1) {
    const sIdx = seriesList.findIndex(v => v.fileName === currentVid.fileName);
    if (sIdx >= 0 && sIdx < seriesList.length - 1) {
      return { vid: seriesList[sIdx + 1], keepQueue: true };
    }
  }
  if (activeQueue.length > 1) {
    const qIdx = activeQueue.findIndex(v => v.fileName === currentVid.fileName);
    if (qIdx >= 0 && qIdx < activeQueue.length - 1) {
      return { vid: activeQueue[qIdx + 1], keepQueue: true };
    }
  }
  if (relatedTopList.length > 0) {
    return { vid: relatedTopList[0], keepQueue: false };
  }
  return null;
}

function playNextEpisode() {
  const nextObj = getNextAutoplayVideo();
  if (nextObj) {
    openWatchPage(nextObj.vid, nextObj.keepQueue ? activeQueue : []);
  }
}

nextEpBtn.onclick = playNextEpisode;
mainVideo.onended = () => {
  if (currentVid) {
    currentVid.progress = currentVid.duration;
    saveVideoState(currentVid);
  }
  if (document.getElementById('autoPlayToggle').checked) {
    playNextEpisode();
  } else {
    playPauseBtn.textContent = '▶';
  }
};
async function closeWatchPage(fromPopState = false) {
  isWatchingNow = false;
  if (currentVid) {
    if (!isRestoringProgress && !currentVid.isShort && mainVideo.currentTime > 1) {
      currentVid.progress = mainVideo.currentTime;
    }
    if (!isRestoringProgress && mainVideo.duration > 0 && !isNaN(mainVideo.duration)) {
      currentVid.duration = mainVideo.duration;
    }
    await saveVideoState(currentVid);
  }
  isRestoringProgress = false;
  unlockSpeed(true);
  setTouchLock(false);
  mainVideo.pause();
  mainVideo.removeAttribute('src');
  if (currentUrl) { URL.revokeObjectURL(currentUrl); currentUrl = null; }
  exitLandscapeFullscreen();
  watchPage.classList.remove('open');
  popOverlayHistoryIfNeeded(fromPopState);
  renderHome();
  pumpImgQueue();
}
document.getElementById('closeWatchBtn').onclick = () => closeWatchPage(false);
document.getElementById('errCloseBtn').onclick = () => closeWatchPage(false);

mainVideo.onerror = () => {
  if (currentVid) {
    if (mainVideo.currentTime > 1) {
      currentVid.progress = mainVideo.currentTime;
      saveVideoState(currentVid);
    }
    resumeFileName = currentVid.fileName;
  }
  document.getElementById('errorMsg').textContent = '⚠️ Trình duyệt không hỗ trợ codec video/âm thanh này hoặc ổ cứng vừa ngắt kết nối.';
  errorBox.style.display = 'flex';
};

document.getElementById('errReconnectBtn').onclick = async () => {
  const targetName = resumeFileName || (currentVid && currentVid.fileName);
  const dirHandle = await getActiveDirHandle();
  try {
    if (dirHandle && (await dirHandle.requestPermission({ mode: 'read' })) === 'granted') {
      await loadWorkspace(dirHandle, 'FAST_SYNC');
    } else {
      await addNewWorkspace();
    }
    const found = allVideos.find(v => v.fileName === targetName);
    if (found) {
      openWatchPage(found);
    } else {
      errorBox.style.display = 'none';
      closeWatchPage();
    }
  } catch (e) {
    await addNewWorkspace();
  }
};

let isScrubbing = false, lastScrubSeek = 0, wasMutedBeforeScrub = false;

function beginSilentScrub() {
  if (!isScrubbing) {
    isScrubbing = true;
    wasMutedBeforeScrub = mainVideo.muted;
    mainVideo.muted = true;
  }
}

function endSilentScrub() {
  if (isScrubbing) {
    isScrubbing = false;
    mainVideo.muted = wasMutedBeforeScrub ? true : isUserMuted;
  }
}

mainVideo.ontimeupdate = () => {
  if (!currentVid || isScrubbing || isRestoringProgress) return;
  seekSlider.value = mainVideo.currentTime;
  timeDisplay.textContent = `${formatTime(mainVideo.currentTime)} / ${formatTime(mainVideo.duration)}`;
  if (Date.now() - lastSaveTime > 2000) {
    lastSaveTime = Date.now();
    currentVid.progress = currentVid.isShort ? 1 : mainVideo.currentTime;
    saveVideoState(currentVid);
  }
};

seekSlider.addEventListener('input', () => {
  beginSilentScrub();
  const target = Number(seekSlider.value);
  timeDisplay.textContent = `${formatTime(target)} / ${formatTime(mainVideo.duration)}`;
  showHud(formatTime(target));
  if (Date.now() - lastScrubSeek > 45) {
    lastScrubSeek = Date.now();
    mainVideo.currentTime = target;
  }
  showOverlay();
});
seekSlider.addEventListener('change', () => {
  mainVideo.currentTime = Number(seekSlider.value);
  endSilentScrub();
});

playPauseBtn.onclick = () => {
  if (mainVideo.paused) { mainVideo.play(); playPauseBtn.textContent = '⏸'; }
  else { mainVideo.pause(); playPauseBtn.textContent = '▶'; }
  showOverlay();
};

async function enterLandscapeFullscreen() {
  try {
    if (watchPage.requestFullscreen) await watchPage.requestFullscreen();
    else watchPage.classList.add('pseudo-fs');
    if (screen.orientation && screen.orientation.lock) {
      await screen.orientation.lock('landscape').catch(() => {});
    }
  } catch (e) {
    watchPage.classList.add('pseudo-fs');
  }
}

function exitLandscapeFullscreen() {
  watchPage.classList.remove('pseudo-fs');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (screen.orientation && screen.orientation.unlock) {
    try { screen.orientation.unlock(); } catch (e) {}
  }
}

document.getElementById('fsBtn').onclick = () => {
  const isFs = document.fullscreenElement || watchPage.classList.contains('pseudo-fs');
  if (!isFs) enterLandscapeFullscreen();
  else exitLandscapeFullscreen();
};

let isTouchLocked = false;
const unlockTouchBtn = document.getElementById('unlockTouchBtn');
function setTouchLock(locked) {
  isTouchLocked = locked;
  if (locked) {
    playerOverlay.classList.add('hidden');
    unlockTouchBtn.style.display = 'block';
    showHud('🔒 Đã khóa cảm ứng');
  } else {
    unlockTouchBtn.style.display = 'none';
  }
}
document.getElementById('touchLockBtn').onclick = (e) => { e.stopPropagation(); setTouchLock(true); };
unlockTouchBtn.onclick = (e) => { e.stopPropagation(); setTouchLock(false); showOverlay(); };

const SPEED_STEPS = [1.0, 1.25, 1.5, 2.0, 2.5, 3.0, 4.0];
let isSpeedLocked = false;
let lockedPlaybackRate = 1.0;
let currentHoldSpeed = 2.0;
const speedBtn = document.getElementById('speedBtn');
const lock2xBadge = document.getElementById('lock2xBadge');

function setPlaybackSpeed(rate, locked = false, hudPrefix = '') {
  mainVideo.playbackRate = rate;
  speedBtn.textContent = rate.toFixed(rate % 1 === 0 ? 1 : 2).replace(/\.00$/, '.0') + 'x';
  isSpeedLocked = locked && rate !== 1.0;
  lockedPlaybackRate = isSpeedLocked ? rate : 1.0;

  if (isSpeedLocked) {
    lock2xBadge.textContent = `⏩ ${speedBtn.textContent}`;
    lock2xBadge.style.display = 'block';
    speedBtn.classList.add('primary');
  } else {
    lock2xBadge.style.display = 'none';
    speedBtn.classList.remove('primary');
  }

  if (hudPrefix) {
    showHud(`${hudPrefix} ${speedBtn.textContent}`);
  }
}

function unlockSpeed(silent = false) {
  setPlaybackSpeed(1.0, false, silent ? '' : '▶ Tốc độ');
}

speedBtn.onclick = (e) => {
  e.stopPropagation();
  const curIdx = SPEED_STEPS.findIndex(s => Math.abs(s - mainVideo.playbackRate) < 0.05);
  const nextRate = SPEED_STEPS[(curIdx + 1) % SPEED_STEPS.length];
  setPlaybackSpeed(nextRate, nextRate !== 1.0, nextRate === 1.0 ? '▶' : '🔒');
  showOverlay();
};

speedBtn.addEventListener('wheel', (e) => {
  e.preventDefault();
  e.stopPropagation();
  const curIdx = Math.max(0, SPEED_STEPS.findIndex(s => Math.abs(s - mainVideo.playbackRate) < 0.05));
  const nextIdx = e.deltaY < 0
    ? Math.min(SPEED_STEPS.length - 1, curIdx + 1)
    : Math.max(0, curIdx - 1);
  const nextRate = SPEED_STEPS[nextIdx];
  setPlaybackSpeed(nextRate, nextRate !== 1.0, nextRate === 1.0 ? '▶' : '🔒');
  showOverlay();
}, { passive: false });

function showHud(text) {
  seekHud.textContent = text; seekHud.style.display = 'block';
  clearTimeout(hudTimer); hudTimer = setTimeout(() => { seekHud.style.display = 'none'; }, 900);
}
function showOverlay() {
  if (isTouchLocked) return;
  playerOverlay.classList.remove('hidden');
  clearTimeout(overlayTimer);
  overlayTimer = setTimeout(() => { if (!mainVideo.paused) playerOverlay.classList.add('hidden'); }, 3000);
}

let wheelAccumSec = 0, wheelBaseTime = 0, wheelCommitTimer = null, lastWheelSeek = 0;

function handleMouseWheelSeek(e) {
  if (!watchPage.classList.contains('open') || isTouchLocked) return;
  if (!e.target || !e.target.closest || !e.target.closest('#videoStage') || e.target.closest('#speedBtn')) return;

  e.preventDefault();
  e.stopPropagation();

  const rawDelta = e.deltaY !== 0 ? e.deltaY : (e.deltaX !== 0 ? e.deltaX : -(e.wheelDelta || 0));
  if (!rawDelta) return;

  if (!wheelCommitTimer) {
    wheelBaseTime = mainVideo.currentTime;
    wheelAccumSec = 0;
    beginSilentScrub();
  }

  const normalized = Math.sign(rawDelta) * Math.min(120, Math.abs(rawDelta));
  const secDelta = -(normalized * 0.04);
  wheelAccumSec += secDelta;

  const targetTime = Math.max(0, Math.min(mainVideo.duration || 0, wheelBaseTime + wheelAccumSec));
  const roundedSec = Math.round(wheelAccumSec);

  seekSlider.value = targetTime;
  timeDisplay.textContent = `${formatTime(targetTime)} / ${formatTime(mainVideo.duration)}`;
  showHud(`${roundedSec >= 0 ? '+' : ''}${roundedSec}s\n${formatTime(targetTime)}`);

  if (Date.now() - lastWheelSeek > 45) {
    lastWheelSeek = Date.now();
    mainVideo.currentTime = targetTime;
  }

  clearTimeout(wheelCommitTimer);
  wheelCommitTimer = setTimeout(() => {
    mainVideo.currentTime = targetTime;
    endSilentScrub();
    wheelCommitTimer = null;
    wheelAccumSec = 0;
  }, 180);
}
document.addEventListener('wheel', handleMouseWheelSeek, { passive: false, capture: true });
videoStage.addEventListener('contextmenu', (e) => e.preventDefault());
videoStage.addEventListener('dragstart', (e) => e.preventDefault());

let touchStartX = 0, touchStartY = 0, touchStartTime = 0, holdStartX = 0;
let gestureMode = 'NONE', swipeTargetTime = 0, lastTapTime = 0, holdTimer = null, lastSwipeSeek = 0;
let ignoreMouseAfterTouch = 0;

videoStage.addEventListener('touchstart', (e) => {
  ignoreMouseAfterTouch = Date.now();
  if (isTouchLocked || e.target.closest('button') || e.target.closest('input')) return;
  touchStartX = e.touches[0].clientX;
  touchStartY = e.touches[0].clientY;
  touchStartTime = mainVideo.currentTime;
  gestureMode = 'NONE';

  clearTimeout(holdTimer);
  holdTimer = setTimeout(() => {
    if (gestureMode === 'NONE' && !mainVideo.paused) {
      gestureMode = 'SPEED_NX';
      holdStartX = touchStartX;
      currentHoldSpeed = 2.0;
      mainVideo.playbackRate = currentHoldSpeed;
      showHud('⏩ 2.0x\n(Kéo ngang đổi tốc độ • Vuốt xuống khóa)');
    }
  }, 350);
}, { passive: true });

videoStage.addEventListener('touchmove', (e) => {
  if (isTouchLocked || e.target.closest('button') || e.target.closest('input')) return;
  const curX = e.touches[0].clientX;
  const curY = e.touches[0].clientY;
  const dx = curX - touchStartX;
  const dy = curY - touchStartY;

  if (gestureMode === 'SPEED_NX') {
    const holdDx = curX - holdStartX;
    const stepShift = Math.round(holdDx / 38);
    const targetIdx = Math.max(1, Math.min(SPEED_STEPS.length - 1, 3 + stepShift));
    const newRate = SPEED_STEPS[targetIdx];

    if (newRate !== currentHoldSpeed) {
      currentHoldSpeed = newRate;
      mainVideo.playbackRate = currentHoldSpeed;
      if (navigator.vibrate) navigator.vibrate(15);
    }

    if (dy > 45 && !isSpeedLocked) {
      setPlaybackSpeed(currentHoldSpeed, true, '🔒 Đã khóa');
    } else if (!isSpeedLocked) {
      showHud(`⏩ ${currentHoldSpeed.toFixed(currentHoldSpeed % 1 === 0 ? 1 : 2)}x\n(◀ Kéo ngang đổi • Vuốt xuống khóa ▼)`);
    }
    return;
  }

  if (gestureMode === 'NONE' && Math.abs(dx) > 15 && Math.abs(dx) > Math.abs(dy)) {
    clearTimeout(holdTimer);
    gestureMode = 'SEEK';
    beginSilentScrub();
  }

  if (gestureMode === 'SEEK') {
    const offsetSec = (dx / window.innerWidth) * 90;
    swipeTargetTime = Math.max(0, Math.min(mainVideo.duration || 0, touchStartTime + offsetSec));
    seekSlider.value = swipeTargetTime;
    showHud(`${offsetSec >= 0 ? '+' : ''}${Math.round(offsetSec)}s\n${formatTime(swipeTargetTime)}`);
    if (Date.now() - lastSwipeSeek > 45) {
      lastSwipeSeek = Date.now();
      mainVideo.currentTime = swipeTargetTime;
    }
  }
}, { passive: true });

videoStage.addEventListener('touchend', (e) => {
  if (isTouchLocked) {
    unlockTouchBtn.style.display = 'block';
    return;
  }
  if (e.target.closest('button') || e.target.closest('input')) return;
  clearTimeout(holdTimer);

  if (gestureMode === 'SPEED_NX') {
    if (!isSpeedLocked) {
      unlockSpeed(true);
      seekHud.style.display = 'none';
    }
    gestureMode = 'NONE';
    return;
  }

  if (gestureMode === 'SEEK') {
    mainVideo.currentTime = swipeTargetTime;
    endSilentScrub();
    gestureMode = 'NONE';
    return;
  }

  const now = Date.now(), tapX = e.changedTouches[0].clientX;
  if (now - lastTapTime < 280) {
    const step = tapX > window.innerWidth / 2 ? 10 : -10;
    mainVideo.currentTime = Math.max(0, Math.min(mainVideo.duration || 0, mainVideo.currentTime + step));
    showHud(step > 0 ? '+10s ⏩' : '⏪ -10s');
    lastTapTime = 0;
  } else {
    lastTapTime = now;
    if (isSpeedLocked) {
      unlockSpeed();
    } else {
      playerOverlay.classList.contains('hidden') ? showOverlay() : playerOverlay.classList.add('hidden');
    }
  }
});

videoStage.addEventListener('mousedown', (e) => {
  if (Date.now() - ignoreMouseAfterTouch < 600) return;
  if (e.button !== 0 || isTouchLocked || e.target.closest('button') || e.target.closest('input')) return;

  const startX = e.clientX;
  const startY = e.clientY;
  let mouseHoldNx = false;

  const mouseTimer = setTimeout(() => {
    if (!mainVideo.paused) {
      mouseHoldNx = true;
      currentHoldSpeed = 2.0;
      mainVideo.playbackRate = currentHoldSpeed;
      showHud('⏩ 2.0x\n(Kéo ngang đổi tốc độ • Kéo xuống khóa)');
    }
  }, 350);

  const onMouseMove = (ev) => {
    if (!mouseHoldNx) return;
    const holdDx = ev.clientX - startX;
    const stepShift = Math.round(holdDx / 38);
    const targetIdx = Math.max(1, Math.min(SPEED_STEPS.length - 1, 3 + stepShift));
    const newRate = SPEED_STEPS[targetIdx];

    if (newRate !== currentHoldSpeed) {
      currentHoldSpeed = newRate;
      mainVideo.playbackRate = currentHoldSpeed;
    }

    if ((ev.clientY - startY > 45) && !isSpeedLocked) {
      setPlaybackSpeed(currentHoldSpeed, true, '🔒 Đã khóa');
    } else if (!isSpeedLocked) {
      showHud(`⏩ ${currentHoldSpeed.toFixed(currentHoldSpeed % 1 === 0 ? 1 : 2)}x\n(◀ Kéo ngang đổi • Kéo xuống khóa ▼)`);
    }
  };

  const cleanupMouseHold = () => {
    clearTimeout(mouseTimer);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('blur', onWindowBlur);
  };

  const onWindowBlur = () => {
    cleanupMouseHold();
    if (mouseHoldNx) {
      mouseHoldNx = false;
      if (!isSpeedLocked) {
        unlockSpeed(true);
        seekHud.style.display = 'none';
      }
    }
  };

  const onMouseUp = (ev) => {
    cleanupMouseHold();

    if (mouseHoldNx) {
      if (!isSpeedLocked) {
        unlockSpeed(true);
        seekHud.style.display = 'none';
      }
      return;
    }

    if (ev.target.closest('button') || ev.target.closest('input')) return;
    if (isSpeedLocked) {
      unlockSpeed();
    } else {
      if (playerOverlay.classList.contains('hidden')) {
        showOverlay();
      } else {
        clearTimeout(overlayTimer);
        playerOverlay.classList.add('hidden');
      }
    }
  };

  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('blur', onWindowBlur);
});
// --- Helpers & Menu ---
function splitMultiTags(str) {
  if (!str) return [];
  return str.split(/[,;]/).map(s => s.trim()).filter(Boolean);
}

function parseDurationStr(str) {
  if (!str) return 0;
  const parts = str.split(':').map(Number);
  if (parts.some(isNaN)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function formatTime(sec) {
  if (!sec || isNaN(sec)) return '00:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
}

function escapeAttr(s) {
  return String(s).replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

const moreMenuBtn = document.getElementById('moreMenuBtn');
const moreMenuDropdown = document.getElementById('moreMenuDropdown');

moreMenuBtn.onclick = (e) => {
  e.stopPropagation();
  moreMenuDropdown.classList.toggle('open');
};
document.addEventListener('click', (e) => {
  if (!e.target.closest('.more-menu-wrap')) {
    moreMenuDropdown.classList.remove('open');
  }
});

document.getElementById('workspaceSelect').onchange = async (e) => {
  const nextId = e.target.value;
  if (!nextId || nextId === activeWsId) return;
  activeWsId = nextId;
  localStorage.setItem('mytube_active_ws', nextId);
  renderWorkspaceUI();
  moreMenuDropdown.classList.remove('open');
  await restoreLastDirectory();
};
document.getElementById('addWsBtn').onclick = () => {
  moreMenuDropdown.classList.remove('open');
  addNewWorkspace();
};
document.getElementById('renameWsBtn').onclick = () => renameCurrentWorkspace();
document.getElementById('relinkWsBtn').onclick = () => {
  moreMenuDropdown.classList.remove('open');
  relinkCurrentWorkspace();
};
document.getElementById('deleteWsBtn').onclick = () => {
  moreMenuDropdown.classList.remove('open');
  deleteCurrentWorkspace();
};

document.getElementById('quickSyncBtn').onclick = async () => {
  moreMenuDropdown.classList.remove('open');
  const dirHandle = await getActiveDirHandle();
  if (!dirHandle) return alert('⚠️ Chưa có kho nào được chọn. Hãy bấm "➕ Thêm kho" trước!');
  try {
    const perm = await dirHandle.requestPermission({ mode: 'read' });
    if (perm !== 'granted') {
      alert('🔒 Trình duyệt chưa cấp quyền đọc ổ cứng (trạng thái: ' + perm + '). Hãy bấm icon 📂 ngay cạnh tên kho để chọn lại thư mục.');
      return;
    }
    if (!(await verifyDriveConnected(dirHandle))) {
      alert('⚠️ Chưa cắm ổ cứng! Vui lòng kiểm tra cáp USB OTG.');
      return;
    }
    await loadWorkspace(dirHandle, 'FAST_SYNC');
  } catch (err) {
    alert(`⚠️ Lỗi cập nhật nhanh (${err.name}): ${err.message}`);
  }
};

document.getElementById('scanAndroidInboxBtn').onclick = async () => {
  moreMenuDropdown.classList.remove('open');
  const dirHandle = await getActiveDirHandle();
  if (!dirHandle) return alert('⚠️ Chưa có kho nào được chọn. Hãy bấm "➕ Thêm kho" trước!');
  try {
    const perm = await dirHandle.requestPermission({ mode: 'read' });
    if (perm !== 'granted') {
      alert('🔒 Trình duyệt chưa cấp quyền đọc ổ cứng. Hãy bấm icon 📂 ngay cạnh tên kho để chọn lại thư mục.');
      return;
    }
    if (!(await verifyDriveConnected(dirHandle))) {
      alert('⚠️ Chưa cắm ổ cứng! Vui lòng kiểm tra cáp USB OTG.');
      return;
    }
    await loadWorkspace(dirHandle, 'ANDROID_INBOX');
  } catch (err) {
    alert(`⚠️ Lỗi quét _Moi_tu_android (${err.name}): ${err.message}`);
  }
};

document.getElementById('rescanBtn').onclick = async () => {
  moreMenuDropdown.classList.remove('open');
  const dirHandle = await getActiveDirHandle();
  if (!dirHandle) return alert('⚠️ Chưa có kho nào được chọn. Hãy bấm "➕ Thêm kho" trước!');
  try {
    let perm = 'prompt';
    if (!isAndroidDevice) {
      perm = await dirHandle.requestPermission({ mode: 'readwrite' }).catch(() => 'prompt');
    }
    if (perm !== 'granted') {
      perm = await dirHandle.requestPermission({ mode: 'read' });
    }
    if (perm !== 'granted') {
      alert('🔒 Trình duyệt chưa cấp quyền đọc ổ cứng. Hãy bấm icon 📂 ngay cạnh tên kho để chọn lại thư mục.');
      return;
    }
    if (!(await verifyDriveConnected(dirHandle))) {
      alert('⚠️ Chưa cắm ổ cứng hoặc ổ cứng vừa bị ngắt kết nối! Vui lòng kiểm tra cáp USB OTG và thử lại.');
      return;
    }
    await loadWorkspace(dirHandle, 'FULL_BG');
  } catch (err) {
    alert(`⚠️ Lỗi quét toàn bộ (${err.name}): ${err.message}`);
  }
};

document.getElementById('emptyPickBtn').onclick = pickDirectory;
document.getElementById('homeLogo').onclick = () => {
  activeChannel = 'ALL';
  searchQuery = '';
  document.getElementById('searchInput').value = '';
  renderChannelBar();
  renderHome();
};

// === HỆ THỐNG TÌM KIẾM + GỢI Ý 4 NHÓM + LỌC CHUYÊN SÂU ===
const searchInputEl = document.getElementById('searchInput');
const searchSuggestDrop = document.getElementById('searchSuggestDrop');

function matchSmartTokens(vid, rawQuery) {
  const qLow = rawQuery.toLowerCase().trim();
  if (!qLow) return true;
  const qClean = qLow.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const tokens = qClean.split(/\s+/).filter(Boolean);
  const targetStr = (vid.searchClean || vid.title.toLowerCase());

  return tokens.every(tok => {
    if (tok.length <= 2) {
      const esc = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(^|[\\s|\\-_.,;()\\[\\]])${esc}`);
      return re.test(targetStr);
    }
    return targetStr.includes(tok);
  });
}

function executeSearchNow(customKeyword = null) {
  if (customKeyword !== null) searchInputEl.value = customKeyword;
  searchQuery = searchInputEl.value.trim();
  searchSuggestDrop.classList.remove('open');
  renderHome();
}

function buildSearchSuggestions(val) {
  const q = val.toLowerCase().trim();
  if (!q) {
    searchSuggestDrop.classList.remove('open');
    return;
  }
  const cleanQ = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const matchStr = (str) => {
    const sLow = String(str || '').toLowerCase();
    const sClean = sLow.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
    return sLow.includes(q) || sClean.includes(cleanQ);
  };

  let html = '';

  const allActorNames = [...new Set([...Object.keys(actorProfiles), ...allVideos.flatMap(v => v.actors)])];
  const matchedActors = allActorNames.filter(name => {
    if (matchStr(name)) return true;
    const prof = actorProfiles[name];
    return prof && prof.aliases.some(al => matchStr(al));
  }).slice(0, 4);

  if (matchedActors.length) {
    html += `<div class="sug-group-label">👤 Diễn viên</div>`;
    matchedActors.forEach(a => {
      const cnt = allVideos.filter(v => v.actors.includes(a)).length;
      html += `<div class="sug-item" data-kw="${escapeAttr(a)}"><span>${escapeHtml(a)}</span><span class="sug-sub">${cnt} video</span></div>`;
    });
  }

  const allTagNames = [...new Set([...Object.values(tagProfiles).map(t => t.name), ...allVideos.flatMap(v => v.genres)])];
  const matchedTags = allTagNames.filter(t => matchStr(t)).slice(0, 4);
  if (matchedTags.length) {
    html += `<div class="sug-group-label">🏷️ Chủ đề (Tag)</div>`;
    matchedTags.forEach(t => {
      const cnt = allVideos.filter(v => v.genres.some(g => g.toLowerCase() === t.toLowerCase())).length;
      html += `<div class="sug-item" data-kw="${escapeAttr(t)}"><span>#${escapeHtml(t)}</span><span class="sug-sub">${cnt} video</span></div>`;
    });
  }

  const allChannels = [...new Set(allVideos.map(v => v.channel))];
  const matchedChannels = allChannels.filter(c => matchStr(c)).slice(0, 3);
  if (matchedChannels.length) {
    html += `<div class="sug-group-label">📺 Kênh</div>`;
    matchedChannels.forEach(c => {
      html += `<div class="sug-item" data-kw="${escapeAttr(c)}"><span>${escapeHtml(c)}</span><span class="sug-sub">Kênh</span></div>`;
    });
  }

  const matchedTitles = allVideos.filter(v => matchStr(v.title)).slice(0, 5);
  if (matchedTitles.length) {
    html += `<div class="sug-group-label">🎬 Video / Phim</div>`;
    matchedTitles.forEach(v => {
      html += `<div class="sug-item" data-kw="${escapeAttr(v.title)}"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(v.title)}</span><span class="sug-sub">${escapeHtml(v.channel)}</span></div>`;
    });
  }

  if (!html) {
    searchSuggestDrop.classList.remove('open');
    return;
  }

  searchSuggestDrop.innerHTML = html;
  searchSuggestDrop.classList.add('open');
  searchSuggestDrop.querySelectorAll('.sug-item').forEach(el => {
    el.onclick = () => executeSearchNow(el.dataset.kw);
  });
}

searchInputEl.oninput = (e) => {
  const val = e.target.value;
  if (!val.trim() && searchQuery) {
    searchQuery = '';
    searchSuggestDrop.classList.remove('open');
    renderHome();
    return;
  }
  buildSearchSuggestions(val);
};
searchInputEl.onfocus = () => {
  if (searchInputEl.value.trim()) buildSearchSuggestions(searchInputEl.value);
};
searchInputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    executeSearchNow();
  } else if (e.key === 'Escape') {
    searchSuggestDrop.classList.remove('open');
  }
});
document.getElementById('execSearchBtn').onclick = () => executeSearchNow();
document.addEventListener('click', (e) => {
  if (!e.target.closest('#searchBoxWrap')) searchSuggestDrop.classList.remove('open');
});

let advState = {
  active: false, keyword: '', channel: 'ALL', duration: 'ALL', status: 'ALL',
  actors: new Set(), tags: new Set()
};

function hasActiveAdvFilter() { return advState.active; }

function matchAdvancedFilter(v, stateObj = advState) {
  if (stateObj.channel !== 'ALL' && v.channel !== stateObj.channel) return false;
  const d = v.duration || 0;
  if (stateObj.duration === 'SHORT' && !v.isShort) return false;
  if (stateObj.duration === 'MED_SHORT' && (v.isShort || d <= 120 || d > 900)) return false;
  if (stateObj.duration === 'MEDIUM' && (d <= 900 || d > 2700)) return false;
  if (stateObj.duration === 'LONG' && d <= 2700) return false;

  if (stateObj.status === 'NEW' && v.progress !== 0) return false;
  if (stateObj.status === 'WATCHING' && !(d > 0 && v.progress > 3 && (v.progress / d) < 0.9)) return false;
  if (stateObj.status === 'WATCHED' && !(v.progress > 0 && (d === 0 || (v.progress / d) >= 0.9))) return false;
  if (stateObj.status === 'FAV' && !v.liked) return false;

  for (const act of stateObj.actors) {
    if (!v.actors.includes(act)) return false;
  }
  for (const tg of stateObj.tags) {
    if (!v.genres.some(g => g.toLowerCase() === tg.toLowerCase())) return false;
  }
  if (stateObj.keyword && !matchSmartTokens(v, stateObj.keyword)) return false;
  return true;
}

function updateAdvPreviewCount() {
  const tempState = {
    keyword: document.getElementById('advKeywordInput').value.trim(),
    channel: document.getElementById('advChannelSelect').value,
    duration: document.getElementById('advDurationSelect').value,
    status: document.querySelector('#advStatusGroup .adv-chip.selected')?.dataset.val || 'ALL',
    actors: new Set([...document.querySelectorAll('#advActorPool .adv-chip.selected')].map(el => el.dataset.val)),
    tags: new Set([...document.querySelectorAll('#advTagPool .adv-chip.selected')].map(el => el.dataset.val))
  };
  const count = allVideos.filter(v => matchAdvancedFilter(v, tempState)).length;
  document.getElementById('applyAdvSearchBtn').textContent = `Xem kết quả (${count})`;
}

function openAdvancedSearch() {
  searchSuggestDrop.classList.remove('open');
  const page = document.getElementById('advancedSearchPage');
  if (!page.classList.contains('open')) pushOverlayHistoryState('adv');
  page.classList.add('open');

  document.getElementById('advKeywordInput').value = advState.keyword || searchInputEl.value.trim();

  const chSel = document.getElementById('advChannelSelect');
  const channels = [...new Set(allVideos.map(v => v.channel))].sort();
  chSel.innerHTML = `<option value="ALL">Tất cả Kênh (${channels.length})</option>` +
    channels.map(c => `<option value="${escapeAttr(c)}" ${advState.channel === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('');

  document.getElementById('advDurationSelect').value = advState.duration;

  document.querySelectorAll('#advStatusGroup .adv-chip').forEach(el => {
    el.classList.toggle('selected', el.dataset.val === advState.status);
    el.onclick = () => {
      document.querySelectorAll('#advStatusGroup .adv-chip').forEach(x => x.classList.remove('selected'));
      el.classList.add('selected');
      updateAdvPreviewCount();
    };
  });

  const actorPool = document.getElementById('advActorPool');
  const allActorNames = [...new Set([...Object.keys(actorProfiles), ...allVideos.flatMap(v => v.actors)])].sort((a, b) => a.localeCompare(b));
  actorPool.innerHTML = allActorNames.map(a =>
    `<div class="adv-chip ${advState.actors.has(a) ? 'selected' : ''}" data-val="${escapeAttr(a)}">${escapeHtml(a)}</div>`
  ).join('');
  actorPool.querySelectorAll('.adv-chip').forEach(el => {
    el.onclick = () => { el.classList.toggle('selected'); updateAdvPreviewCount(); };
  });

  const tagPool = document.getElementById('advTagPool');
  const allTagNames = [...new Set([...Object.values(tagProfiles).map(t => t.name), ...allVideos.flatMap(v => v.genres)])].sort((a, b) => a.localeCompare(b));
  tagPool.innerHTML = allTagNames.map(t =>
    `<div class="adv-chip ${advState.tags.has(t) ? 'selected' : ''}" data-val="${escapeAttr(t)}">#${escapeHtml(t)}</div>`
  ).join('');
  tagPool.querySelectorAll('.adv-chip').forEach(el => {
    el.onclick = () => { el.classList.toggle('selected'); updateAdvPreviewCount(); };
  });

  updateAdvPreviewCount();
}

function closeAdvancedSearch(fromPopState = false) {
  const page = document.getElementById('advancedSearchPage');
  if (!page.classList.contains('open')) return;
  page.classList.remove('open');
  popOverlayHistoryIfNeeded(fromPopState);
}

function clearAdvancedFilters() {
  advState = { active: false, keyword: '', channel: 'ALL', duration: 'ALL', status: 'ALL', actors: new Set(), tags: new Set() };
  searchInputEl.value = '';
  searchQuery = '';
  document.getElementById('activeAdvBanner').classList.remove('open');
  renderHome();
}

document.getElementById('openAdvSearchBtn').onclick = openAdvancedSearch;
document.getElementById('closeAdvSearchBtn').onclick = () => closeAdvancedSearch(false);
document.getElementById('advKeywordInput').oninput = updateAdvPreviewCount;
document.getElementById('advChannelSelect').onchange = updateAdvPreviewCount;
document.getElementById('advDurationSelect').onchange = updateAdvPreviewCount;

document.getElementById('advActorFilter').oninput = (e) => {
  const q = e.target.value.toLowerCase().trim();
  document.querySelectorAll('#advActorPool .adv-chip').forEach(el => {
    el.style.display = !q || el.dataset.val.toLowerCase().includes(q) ? 'inline-block' : 'none';
  });
};
document.getElementById('advTagFilter').oninput = (e) => {
  const q = e.target.value.toLowerCase().trim();
  document.querySelectorAll('#advTagPool .adv-chip').forEach(el => {
    el.style.display = !q || el.dataset.val.toLowerCase().includes(q) ? 'inline-block' : 'none';
  });
};

document.getElementById('resetAdvFormBtn').onclick = () => {
  advState = { active: false, keyword: '', channel: 'ALL', duration: 'ALL', status: 'ALL', actors: new Set(), tags: new Set() };
  document.getElementById('advActorFilter').value = '';
  document.getElementById('advTagFilter').value = '';
  openAdvancedSearch();
};

document.getElementById('applyAdvSearchBtn').onclick = () => {
  advState.keyword = document.getElementById('advKeywordInput').value.trim();
  advState.channel = document.getElementById('advChannelSelect').value;
  advState.duration = document.getElementById('advDurationSelect').value;
  advState.status = document.querySelector('#advStatusGroup .adv-chip.selected')?.dataset.val || 'ALL';
  advState.actors = new Set([...document.querySelectorAll('#advActorPool .adv-chip.selected')].map(el => el.dataset.val));
  advState.tags = new Set([...document.querySelectorAll('#advTagPool .adv-chip.selected')].map(el => el.dataset.val));

  const hasAny = Boolean(advState.keyword) || advState.channel !== 'ALL' || advState.duration !== 'ALL' ||
                 advState.status !== 'ALL' || advState.actors.size > 0 || advState.tags.size > 0;
  advState.active = hasAny;
  searchInputEl.value = advState.keyword;
  searchQuery = advState.keyword;
  closeAdvancedSearch(false);

  const banner = document.getElementById('activeAdvBanner');
  if (hasAny) {
    const parts = [];
    if (advState.channel !== 'ALL') parts.push(`Kênh: ${advState.channel}`);
    if (advState.actors.size) parts.push(`${advState.actors.size} diễn viên`);
    if (advState.tags.size) parts.push(`${advState.tags.size} Tag`);
    if (advState.duration !== 'ALL') parts.push(`Thời lượng`);
    if (advState.status !== 'ALL') parts.push(`Trạng thái`);
    if (advState.keyword) parts.push(`"${advState.keyword}"`);
    document.getElementById('activeAdvSummary').textContent = `🎛️ Đang lọc: ${parts.join(' • ')}`;
    banner.classList.add('open');
  } else {
    banner.classList.remove('open');
  }
  renderHome();
};

document.getElementById('sortSelect').onchange = (e) => { sortMode = e.target.value; renderHome(); };

const gridColsSelect = document.getElementById('gridColsSelect');
function applyGridCols(val) {
  document.body.classList.remove('cols-2', 'cols-3', 'cols-4');
  if (val !== 'auto') document.body.classList.add(`cols-${val}`);
  gridColsSelect.value = val;
  localStorage.setItem('mytube_grid_cols', val);
}
gridColsSelect.onchange = (e) => applyGridCols(e.target.value);
applyGridCols(localStorage.getItem('mytube_grid_cols') || 'auto');
// --- Chế độ Chọn nhiều (Long-Hold Batch Actions) ---
let isSelectMode = false;
const selectedFiles = new Set();

function updateBatchUI() {
  document.getElementById('selectedCountText').textContent = `Đã chọn: ${selectedFiles.size}`;
  const allSelected = currentFilteredList.length > 0 && selectedFiles.size === currentFilteredList.length;
  document.getElementById('selectAllBtn').textContent = allSelected ? 'Bỏ chọn hết' : `Chọn tất cả (${currentFilteredList.length})`;
}

function toggleSelectVideo(fileName, cardEl) {
  if (selectedFiles.has(fileName)) {
    selectedFiles.delete(fileName);
    if (cardEl) cardEl.classList.remove('selected');
  } else {
    selectedFiles.add(fileName);
    if (cardEl) cardEl.classList.add('selected');
  }
  updateBatchUI();
}

function setSelectMode(active) {
  isSelectMode = active;
  selectedFiles.clear();
  document.body.classList.toggle('select-mode', active);
  document.getElementById('batchBar').classList.toggle('open', active);
  if (active) stopActivePreview();
  document.querySelectorAll('.card.selected').forEach(el => el.classList.remove('selected'));
  updateBatchUI();
}

document.getElementById('exitSelectBtn').onclick = () => setSelectMode(false);

document.getElementById('selectAllBtn').onclick = () => {
  const allSelected = currentFilteredList.length > 0 && selectedFiles.size === currentFilteredList.length;
  selectedFiles.clear();
  if (!allSelected) {
    currentFilteredList.forEach(v => selectedFiles.add(v.fileName));
  }
  document.querySelectorAll('#videoGrid .card').forEach(card => {
    card.classList.toggle('selected', selectedFiles.has(card.dataset.file));
  });
  updateBatchUI();
};

async function applyBatchAction(actionType) {
  if (!selectedFiles.size) return;
  for (const vid of allVideos) {
    if (!selectedFiles.has(vid.fileName)) continue;
    if (actionType === 'FAV') {
      vid.liked = true;
    } else if (actionType === 'WATCHED') {
      if (vid.progress === 0) vid.progress = vid.duration > 0 ? vid.duration : 1;
    } else if (actionType === 'UNWATCHED') {
      vid.progress = 0;
    }
    await saveVideoState(vid);
  }
  setSelectMode(false);
  renderHome();
}

document.getElementById('batchFavBtn').onclick = () => applyBatchAction('FAV');
document.getElementById('batchWatchedBtn').onclick = () => applyBatchAction('WATCHED');
document.getElementById('batchUnwatchedBtn').onclick = () => applyBatchAction('UNWATCHED');

// === CHUYỂN KÊNH NHANH & XUẤT LỆNH CHO PC ===
let moveChannelQueue = JSON.parse(localStorage.getItem('mytube_move_ch_queue') || '{}');
let pendingMoveVideos = [];

function getQueuedChannelOverride(fileName) {
  return moveChannelQueue[fileName] || null;
}

function updateExportMoveBtnUI() {
  const count = Object.keys(moveChannelQueue).length;
  const btn = document.getElementById('exportMoveQueueBtn');
  const moreBtn = document.getElementById('moreMenuBtn');
  if (moreBtn) {
    moreBtn.classList.toggle('has-pending-queue', count > 0);
  }
  if (!btn) return;
  if (count > 0) {
    btn.style.display = 'flex';
    btn.textContent = `📤 Xuất lệnh chuyển kênh (${count})`;
  } else {
    btn.style.display = 'none';
  }
}
updateExportMoveBtnUI();

function openMoveChannelModal(videoList) {
  if (!videoList || !videoList.length) return;
  pendingMoveVideos = videoList;
  const modal = document.getElementById('moveChannelModal');
  const titleEl = document.getElementById('mcModalTitle');
  const searchEl = document.getElementById('mcSearchInput');

  titleEl.textContent = videoList.length === 1
    ? `📁 Chuyển kênh: ${videoList[0].title}`
    : `📁 Chuyển kênh cho ${videoList.length} video`;
  searchEl.value = '';
  renderMoveChannelList('');
  if (!modal.classList.contains('open')) pushOverlayHistoryState('move_ch');
  modal.classList.add('open');
  setTimeout(() => searchEl.focus(), 80);
}

function closeMoveChannelModal(fromPopState = false) {
  const modal = document.getElementById('moveChannelModal');
  if (!modal.classList.contains('open')) return;
  modal.classList.remove('open');
  popOverlayHistoryIfNeeded(fromPopState);
}

function renderMoveChannelList(filterText) {
  const q = filterText.trim().toLowerCase();
  const cleanQ = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const listEl = document.getElementById('mcChannelList');
  const newBtn = document.getElementById('mcCreateNewBtn');

  const channels = [...new Set([
    ...allVideos.map(v => v.channel),
    ...Object.keys(channelAvatars).map(k => {
      const found = allVideos.find(v => v.channel.toLowerCase() === k);
      return found ? found.channel : k;
    })
  ])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const curCh = pendingMoveVideos.length === 1 ? pendingMoveVideos[0].channel : '';
  const exactExists = channels.some(c => c.toLowerCase() === q);

  if (filterText.trim() && !exactExists) {
    newBtn.style.display = 'flex';
    newBtn.textContent = `➕ Tạo kênh mới: "${filterText.trim()}"`;
    newBtn.onclick = () => applyMoveChannel(filterText.trim());
  } else {
    newBtn.style.display = 'none';
  }

  const filtered = channels.filter(ch => {
    if (!q) return true;
    const cLow = ch.toLowerCase();
    const cClean = cLow.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
    return cLow.includes(q) || cClean.includes(cleanQ);
  });

  listEl.innerHTML = '';
  filtered.forEach(ch => {
    const isCur = ch === curCh;
    const av = channelAvatars[ch.toLowerCase()];
    const avHtml = av
      ? `<img class="yt-avatar" style="width:30px;height:30px;" src="${av}" alt="">`
      : `<div class="yt-avatar" style="width:30px;height:30px;font-size:0.82rem;">${escapeHtml(ch.charAt(0).toUpperCase())}</div>`;

    const row = document.createElement('div');
    row.className = 'mc-item' + (isCur ? ' current' : '');
    row.innerHTML = `${avHtml}<span style="flex:1;font-weight:600;font-size:0.9rem;">${escapeHtml(ch)}</span>${isCur ? '<span style="font-size:0.75rem;color:#aaa;">Hiện tại</span>' : ''}`;
    row.onclick = () => applyMoveChannel(ch);
    listEl.appendChild(row);
  });
}

function applyMoveChannel(targetChannel) {
  pendingMoveVideos.forEach(vid => {
    vid.channel = targetChannel;
    moveChannelQueue[vid.fileName] = targetChannel;
  });
  localStorage.setItem('mytube_move_ch_queue', JSON.stringify(moveChannelQueue));
  updateExportMoveBtnUI();
  closeMoveChannelModal(false);

  if (currentVid && pendingMoveVideos.some(v => v.fileName === currentVid.fileName)) {
    document.getElementById('watchChName').textContent = targetChannel;
  }
  if (shortsPlaylist[currentShortIdx] && pendingMoveVideos.some(v => v.fileName === shortsPlaylist[currentShortIdx].fileName)) {
    document.getElementById('shortsChannel').textContent = `@${targetChannel}`;
  }
  if (isSelectMode) setSelectMode(false);
  renderChannelBar();
  renderHome();
}

document.getElementById('mcSearchInput').oninput = (e) => renderMoveChannelList(e.target.value);
document.getElementById('closeMcModalBtn').onclick = () => closeMoveChannelModal(false);
document.getElementById('watchMoveChBtn').onclick = () => { if (currentVid) openMoveChannelModal([currentVid]); };
document.getElementById('shortsMoveChBtn').onclick = (e) => {
  e.stopPropagation();
  if (shortsPlaylist[currentShortIdx]) openMoveChannelModal([shortsPlaylist[currentShortIdx]]);
};
document.getElementById('batchMoveChBtn').onclick = () => {
  const list = allVideos.filter(v => selectedFiles.has(v.fileName));
  if (list.length) openMoveChannelModal(list);
};

document.getElementById('exportMoveQueueBtn').onclick = async () => {
  moreMenuDropdown.classList.remove('open');
  const entries = Object.entries(moveChannelQueue).map(([fileName, newChannel]) => ({ fileName, newChannel }));
  if (!entries.length) return;

  const jsonContent = JSON.stringify({ exportedAt: new Date().toISOString(), moves: entries }, null, 2);

  let savedDirect = false;
  const dirHandle = await getActiveDirHandle();
  if (dirHandle && !isAndroidDevice) {
    try {
      if ((await dirHandle.requestPermission({ mode: 'readwrite' })) === 'granted') {
        const fh = await dirHandle.getFileHandle('move_channel_queue.json', { create: true });
        const w = await fh.createWritable();
        await w.write(jsonContent);
        await w.close();
        savedDirect = true;
      }
    } catch (e) {}
  }

  if (!savedDirect) {
    const blob = new Blob([jsonContent], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'move_channel_queue.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (confirm(savedDirect
    ? '✅ Đã xuất trực tiếp tệp move_channel_queue.json vào thư mục kho! Xóa hàng đợi trên trình duyệt?'
    : '📥 Đã tải tệp move_channel_queue.json về thư mục Download! Xóa hàng đợi trên trình duyệt?')) {
    moveChannelQueue = {};
    localStorage.removeItem('mytube_move_ch_queue');
    updateExportMoveBtnUI();
  }
};

// --- Hỗ trợ dùng chuột cuộn ngang ---
function enableMouseHorizontalScroll(el) {
  if (!el) return;
  el.addEventListener('wheel', (e) => {
    if (e.deltaY !== 0) {
      e.preventDefault();
      el.scrollLeft += e.deltaY * 1.5;
    }
  }, { passive: false });

  let isDown = false, startX = 0, scrollStart = 0, hasDragged = false;
  el.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    isDown = true; hasDragged = false;
    startX = e.pageX - el.offsetLeft;
    scrollStart = el.scrollLeft;
  });
  window.addEventListener('mousemove', (e) => {
    if (!isDown) return;
    const x = e.pageX - el.offsetLeft;
    const walk = x - startX;
    if (Math.abs(walk) > 6) hasDragged = true;
    if (hasDragged) el.scrollLeft = scrollStart - walk;
  });
  window.addEventListener('mouseup', () => { isDown = false; });
  el.addEventListener('click', (e) => {
    if (hasDragged) { e.stopPropagation(); e.preventDefault(); hasDragged = false; }
  }, true);
}

enableMouseHorizontalScroll(document.getElementById('channelBar'));
enableMouseHorizontalScroll(document.getElementById('cwRow'));
document.getElementById('seeAllNewBtn').onclick = () => setChannel('NEW');
enableMouseHorizontalScroll(document.getElementById('newRow'));
document.getElementById('seeAllShortsBtn').onclick = () => setChannel('SHORTS');
enableMouseHorizontalScroll(document.getElementById('shortsRow'));

// --- Trình phát lướt dọc Shorts (#shortsPage) ---
const shortsPage = document.getElementById('shortsPage');
const shortsStage = document.getElementById('shortsStage');
const shortsVideo = document.getElementById('shortsVideo');
const shortsOverlay = document.getElementById('shortsOverlay');
const shortsSeekSlider = document.getElementById('shortsSeekSlider');
const shortsTimeDisplay = document.getElementById('shortsTimeDisplay');
const shortsPlayPauseBtn = document.getElementById('shortsPlayPauseBtn');
const shortsLoopModeBtn = document.getElementById('shortsLoopModeBtn');
const shorts2xBadge = document.getElementById('shorts2xBadge');

let shortsPlaylist = [], currentShortIdx = 0, shortsUrl = null;
let isShortsLoop = localStorage.getItem('mytube_shorts_loop') !== 'false';
let isShortsScrubbing = false, shortsOverlayTimer = null;
let isShorts2xLocked = false, shortsHoldTimer = null;

function updateShortsLoopUI() {
  shortsVideo.loop = isShortsLoop;
  shortsLoopModeBtn.textContent = isShortsLoop ? '🔁 Lặp lại' : '⏭ Tự chuyển tiếp';
  shortsLoopModeBtn.classList.toggle('active', !isShortsLoop);
}
updateShortsLoopUI();

shortsLoopModeBtn.onclick = (e) => {
  e.stopPropagation();
  isShortsLoop = !isShortsLoop;
  localStorage.setItem('mytube_shorts_loop', isShortsLoop);
  updateShortsLoopUI();
  showShortsOverlay();
};

function showShortsOverlay() {
  shortsOverlay.classList.remove('hidden');
  clearTimeout(shortsOverlayTimer);
  shortsOverlayTimer = setTimeout(() => {
    if (!shortsVideo.paused && !isShortsScrubbing) shortsOverlay.classList.add('hidden');
  }, 3000);
}

function setShortsSpeed2x(active, locked = false) {
  shortsVideo.playbackRate = active ? 2.0 : 1.0;
  isShorts2xLocked = active && locked;
  shorts2xBadge.style.display = active ? 'block' : 'none';
  shorts2xBadge.textContent = isShorts2xLocked ? '🔒 2.0x' : '⏩ 2.0x';
}

async function openShortsPlayer(list, startIndex = 0) {
  if (!list || !list.length) return;
  isWatchingNow = true;
  shortsPlaylist = list;
  currentShortIdx = Math.max(0, Math.min(list.length - 1, startIndex));
  if (!shortsPage.classList.contains('open')) pushOverlayHistoryState('shorts');
  shortsPage.classList.add('open');
  await playShortAtIndex(currentShortIdx);
}

async function playShortAtIndex(idx) {
  currentShortIdx = idx;
  const vid = shortsPlaylist[idx];
  if (!isShorts2xLocked) setShortsSpeed2x(false, false);
  showShortsOverlay();
  document.getElementById('shortsCounter').textContent = `${idx + 1} / ${shortsPlaylist.length}`;
  document.getElementById('shortsChannel').textContent = `@${vid.channel}`;
  document.getElementById('shortsTitle').textContent = vid.title;
  document.getElementById('shortsChannel').onclick = (e) => {
    e.stopPropagation();
    closeShortsPlayer(false);
    setChannel(vid.channel);
  };

  const favBtn = document.getElementById('shortsFavBtn');
  favBtn.textContent = vid.liked ? '❤️' : '🤍';
  favBtn.onclick = async (e) => {
    e.stopPropagation();
    vid.liked = !vid.liked;
    favBtn.textContent = vid.liked ? '❤️' : '🤍';
    await saveVideoState(vid);
  };

  const muteBtnS = document.getElementById('shortsMuteBtn');
  shortsVideo.muted = isUserMuted;
  muteBtnS.textContent = isUserMuted ? '🔇' : '🔊';
  muteBtnS.onclick = (e) => {
    e.stopPropagation();
    isUserMuted = !isUserMuted;
    shortsVideo.muted = isUserMuted;
    muteBtnS.textContent = isUserMuted ? '🔇' : '🔊';
    localStorage.setItem('mytube_muted', isUserMuted);
    showShortsOverlay();
  };

  shortsVideo.pause();
  shortsVideo.removeAttribute('src');
  shortsVideo.load();
  if (shortsUrl) { URL.revokeObjectURL(shortsUrl); shortsUrl = null; }
  shortsStage.classList.remove('landscape-short');
  shortsSeekSlider.value = 0;
  shortsTimeDisplay.textContent = '00:00 / 00:00';

  try {
    const file = await readFileSmart(vid.fileHandle);
    shortsUrl = URL.createObjectURL(file);
    shortsVideo.src = shortsUrl;
    shortsVideo.onloadedmetadata = () => {
      if (shortsVideo.videoWidth > shortsVideo.videoHeight) {
        shortsStage.classList.add('landscape-short');
      }
      const detQ = detectQualityLabel(shortsVideo.videoWidth, shortsVideo.videoHeight);
      if (detQ && vid.quality !== detQ) { vid.quality = detQ; saveVideoState(vid); }
      shortsSeekSlider.max = shortsVideo.duration || 100;
      shortsTimeDisplay.textContent = `00:00 / ${formatTime(shortsVideo.duration)}`;
      if (vid.progress === 0) { vid.progress = 1; saveVideoState(vid); }
      if (isShorts2xLocked) shortsVideo.playbackRate = 2.0;
      shortsVideo.play().then(() => {
        shortsPlayPauseBtn.textContent = '⏸';
      }).catch(() => {
        shortsPlayPauseBtn.textContent = '▶';
      });
    };
  } catch (e) {}
}

shortsVideo.ontimeupdate = () => {
  if (isShortsScrubbing || !shortsVideo.duration) return;
  shortsSeekSlider.value = shortsVideo.currentTime;
  shortsTimeDisplay.textContent = `${formatTime(shortsVideo.currentTime)} / ${formatTime(shortsVideo.duration)}`;
};

shortsVideo.onended = () => {
  if (!isShortsLoop) {
    if (currentShortIdx < shortsPlaylist.length - 1) {
      playShortAtIndex(currentShortIdx + 1);
    } else {
      shortsPlayPauseBtn.textContent = '▶';
      showShortsOverlay();
    }
  }
};

shortsSeekSlider.addEventListener('input', (e) => {
  e.stopPropagation();
  isShortsScrubbing = true;
  const t = Number(shortsSeekSlider.value);
  shortsTimeDisplay.textContent = `${formatTime(t)} / ${formatTime(shortsVideo.duration)}`;
  shortsVideo.currentTime = t;
  showShortsOverlay();
});
shortsSeekSlider.addEventListener('change', (e) => {
  e.stopPropagation();
  shortsVideo.currentTime = Number(shortsSeekSlider.value);
  isShortsScrubbing = false;
});

shortsPlayPauseBtn.onclick = (e) => {
  e.stopPropagation();
  if (shortsVideo.paused) {
    shortsVideo.play().catch(() => {});
    shortsPlayPauseBtn.textContent = '⏸';
  } else {
    shortsVideo.pause();
    shortsPlayPauseBtn.textContent = '▶';
  }
  showShortsOverlay();
};

function closeShortsPlayer(fromPopState = false) {
  isWatchingNow = false;
  setShortsSpeed2x(false, false);
  shortsVideo.pause();
  shortsVideo.removeAttribute('src');
  shortsVideo.load();
  if (shortsUrl) { URL.revokeObjectURL(shortsUrl); shortsUrl = null; }
  shortsPage.classList.remove('open');
  popOverlayHistoryIfNeeded(fromPopState);
  renderHome();
  pumpImgQueue();
}

document.getElementById('closeShortsBtn').onclick = (e) => { e.stopPropagation(); closeShortsPlayer(false); };
document.getElementById('shortsPrevBtn').onclick = (e) => {
  e.stopPropagation();
  if (currentShortIdx > 0) playShortAtIndex(currentShortIdx - 1);
};
document.getElementById('shortsNextBtn').onclick = (e) => {
  e.stopPropagation();
  if (currentShortIdx < shortsPlaylist.length - 1) playShortAtIndex(currentShortIdx + 1);
};

let shortTouchY = 0, isShortHold2x = false, ignoreShortMouseAfterTouch = 0;
shortsStage.addEventListener('touchstart', (e) => {
  ignoreShortMouseAfterTouch = Date.now();
  if (e.target.closest('button') || e.target.closest('input')) return;
  shortTouchY = e.touches[0].clientY;
  isShortHold2x = false;

  clearTimeout(shortsHoldTimer);
  shortsHoldTimer = setTimeout(() => {
    if (!shortsVideo.paused) {
      isShortHold2x = true;
      setShortsSpeed2x(true, false);
    }
  }, 350);
}, { passive: true });

shortsStage.addEventListener('touchmove', (e) => {
  if (e.target.closest('button') || e.target.closest('input')) return;
  const dy = e.touches[0].clientY - shortTouchY;
  if (isShortHold2x) {
    if (dy > 45 && !isShorts2xLocked) setShortsSpeed2x(true, true);
  } else if (Math.abs(dy) > 15) {
    clearTimeout(shortsHoldTimer);
  }
}, { passive: true });

shortsStage.addEventListener('touchend', (e) => {
  if (e.target.closest('button') || e.target.closest('input')) return;
  clearTimeout(shortsHoldTimer);

  if (isShortHold2x) {
    if (!isShorts2xLocked) setShortsSpeed2x(false, false);
    isShortHold2x = false;
    return;
  }

  const dy = e.changedTouches[0].clientY - shortTouchY;
  if (dy < -45 && currentShortIdx < shortsPlaylist.length - 1) {
    playShortAtIndex(currentShortIdx + 1);
  } else if (dy > 45 && currentShortIdx > 0) {
    playShortAtIndex(currentShortIdx - 1);
  } else {
    if (isShorts2xLocked) {
      setShortsSpeed2x(false, false);
    } else if (shortsVideo.paused) {
      shortsVideo.play().catch(() => {});
      shortsPlayPauseBtn.textContent = '⏸';
    } else {
      shortsVideo.pause();
      shortsPlayPauseBtn.textContent = '▶';
    }
    showShortsOverlay();
  }
});

shortsStage.addEventListener('mousedown', (e) => {
  if (Date.now() - ignoreShortMouseAfterTouch < 600) return;
  if (e.button !== 0 || e.target.closest('button') || e.target.closest('input')) return;
  const startY = e.clientY;
  let mouse2x = false;

  const t = setTimeout(() => {
    if (!shortsVideo.paused) {
      mouse2x = true;
      setShortsSpeed2x(true, false);
    }
  }, 350);

  const onMove = (ev) => {
    if (mouse2x && (ev.clientY - startY > 45) && !isShorts2xLocked) {
      setShortsSpeed2x(true, true);
    }
  };
  const cleanupShortMouse = () => {
    clearTimeout(t);
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    window.removeEventListener('blur', onShortBlur);
  };
  const onShortBlur = () => {
    cleanupShortMouse();
    if (mouse2x) {
      mouse2x = false;
      if (!isShorts2xLocked) setShortsSpeed2x(false, false);
    }
  };
  const onUp = (ev) => {
    cleanupShortMouse();
    if (mouse2x) {
      if (!isShorts2xLocked) setShortsSpeed2x(false, false);
      return;
    }
    if (ev.target.closest('button') || ev.target.closest('input')) return;
    if (isShorts2xLocked) {
      setShortsSpeed2x(false, false);
    } else if (shortsVideo.paused) {
      shortsVideo.play().catch(() => {});
      shortsPlayPauseBtn.textContent = '⏸';
    } else {
      shortsVideo.pause();
      shortsPlayPauseBtn.textContent = '▶';
    }
    showShortsOverlay();
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  window.addEventListener('blur', onShortBlur);
});

shortsStage.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (e.deltaY > 15 && currentShortIdx < shortsPlaylist.length - 1) playShortAtIndex(currentShortIdx + 1);
  else if (e.deltaY < -15 && currentShortIdx > 0) playShortAtIndex(currentShortIdx - 1);
}, { passive: false });

const autoPlayToggle = document.getElementById('autoPlayToggle');
const autoPlayRelToggle = document.getElementById('autoPlayRelToggle');
autoPlayToggle.onchange = () => { autoPlayRelToggle.checked = autoPlayToggle.checked; };
autoPlayRelToggle.onchange = () => { autoPlayToggle.checked = autoPlayRelToggle.checked; };

document.getElementById('libTabActors').onclick = () => {
  libSubTab = 'ACTORS';
  document.getElementById('libTabActors').classList.add('active');
  document.getElementById('libTabTags').classList.remove('active');
  renderHome();
};
document.getElementById('libTabTags').onclick = () => {
  libSubTab = 'TAGS';
  document.getElementById('libTabTags').classList.add('active');
  document.getElementById('libTabActors').classList.remove('active');
  renderHome();
};

// === BẮT SỰ KIỆN NÚT BACK ANDROID (POPSTATE) & PHÍM ESCAPE / SPACE ===
window.addEventListener('popstate', () => {
  if (isProgrammaticBack) {
    isProgrammaticBack = false;
    return;
  }
  if (document.getElementById('moveChannelModal').classList.contains('open')) {
    closeMoveChannelModal(true);
    return;
  }
  if (shortsPage.classList.contains('open')) {
    closeShortsPlayer(true);
    return;
  }
  if (watchPage.classList.contains('open')) {
    closeWatchPage(true);
    return;
  }
  if (document.getElementById('advancedSearchPage').classList.contains('open')) {
    closeAdvancedSearch(true);
    return;
  }
  overlayDepth = 0;
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (document.getElementById('moveChannelModal').classList.contains('open')) {
      closeMoveChannelModal(false);
    } else if (document.fullscreenElement || watchPage.classList.contains('pseudo-fs')) {
      exitLandscapeFullscreen();
    } else if (shortsPage.classList.contains('open')) {
      closeShortsPlayer(false);
    } else if (watchPage.classList.contains('open')) {
      closeWatchPage(false);
    } else if (document.getElementById('advancedSearchPage').classList.contains('open')) {
      closeAdvancedSearch(false);
    } else if (isSelectMode) {
      setSelectMode(false);
    }
  } else if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
    if (watchPage.classList.contains('open')) {
      e.preventDefault();
      playPauseBtn.click();
    } else if (shortsPage.classList.contains('open')) {
      e.preventDefault();
      shortsPlayPauseBtn.click();
    }
  }
});

if ('serviceWorker' in navigator) {
  let swRefreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swRefreshing) return;
    swRefreshing = true;
    window.location.reload();
  });
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// === LOGIC BUBBLE TAB HÌNH TRỤ DỌC ===
(function initScrollBubble() {
  const pill = document.getElementById('scrollBubblePill');
  const sbTopBtn = document.getElementById('sbTopBtn');
  const sbBottomBtn = document.getElementById('sbBottomBtn');
  if (!pill) return;

  const savedTop = localStorage.getItem('mytube_sb_top');
  const savedSide = localStorage.getItem('mytube_sb_side');
  const savedExp = localStorage.getItem('mytube_sb_expanded') === 'true';

  if (savedTop) pill.style.top = savedTop;
  if (savedSide === 'left') pill.classList.add('snap-left');
  if (savedExp) pill.classList.add('expanded');

  let hasPhysicalMouse = false;
  function updateBubbleVisibility() {
    const isWatchOpen = document.getElementById('watchPage').classList.contains('open');
    const isShortsOpen = document.getElementById('shortsPage').classList.contains('open');
    const isAdvOpen = document.getElementById('advancedSearchPage')?.classList.contains('open');
    if (isWatchOpen || isShortsOpen || isAdvOpen) {
      pill.classList.remove('visible');
      return;
    }
    const isDesktopMouse = !isAndroidDevice && window.matchMedia('(pointer: fine)').matches;
    if (hasPhysicalMouse || isDesktopMouse) {
      pill.classList.add('visible');
    } else {
      pill.classList.remove('visible');
    }
  }

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && !hasPhysicalMouse) {
      hasPhysicalMouse = true;
      updateBubbleVisibility();
    } else if (e.pointerType === 'touch' && hasPhysicalMouse) {
      hasPhysicalMouse = false;
      updateBubbleVisibility();
    }
  }, { passive: true });
window.addEventListener('wheel', () => {
    if (!hasPhysicalMouse) {
      hasPhysicalMouse = true;
      updateBubbleVisibility();
    }
  }, { passive: true });
  window.addEventListener('resize', updateBubbleVisibility);
  updateBubbleVisibility();

  pill.addEventListener('wheel', (e) => {
    e.preventDefault();
    e.stopPropagation();
    window.scrollBy({ top: e.deltaY * 1.6, behavior: 'auto' });
  }, { passive: false });

  sbTopBtn.onclick = (e) => {
    e.stopPropagation();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  sbBottomBtn.onclick = (e) => {
    e.stopPropagation();
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
  };

  let isDragging = false, hasMoved = false, startY = 0, startTopPx = 0;

  pill.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    isDragging = true;
    hasMoved = false;
    pill.classList.add('dragging');
    const rect = pill.getBoundingClientRect();
    startY = e.clientY;
    startTopPx = rect.top + rect.height / 2;
  });

  window.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const dy = e.clientY - startY;
    if (Math.abs(dy) > 5) hasMoved = true;
    if (!hasMoved) return;

    const minTop = 100;
    const maxTop = window.innerHeight - 100;
    const clampedTop = Math.max(minTop, Math.min(maxTop, startTopPx + dy));
    pill.style.top = ((clampedTop / window.innerHeight) * 100).toFixed(1) + '%';

    if (e.clientX < window.innerWidth * 0.35) {
      pill.classList.add('snap-left');
    } else if (e.clientX > window.innerWidth * 0.65) {
      pill.classList.remove('snap-left');
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (!isDragging) return;
    isDragging = false;
    pill.classList.remove('dragging');

    if (hasMoved) {
      localStorage.setItem('mytube_sb_top', pill.style.top || '50%');
      localStorage.setItem('mytube_sb_side', pill.classList.contains('snap-left') ? 'left' : 'right');
    } else if (!e.target.closest('button')) {
      const isNowExp = pill.classList.toggle('expanded');
      localStorage.setItem('mytube_sb_expanded', isNowExp);
    }
  });
})();

initDB().then(restoreLastDirectory);
