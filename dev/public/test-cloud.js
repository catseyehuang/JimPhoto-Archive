document.addEventListener('DOMContentLoaded', () => {
  // Elements
  const elRefScroll = document.getElementById('ref-scroll');
  const elTestGrid = document.getElementById('test-grid');
  const elBtnRunAll = document.getElementById('btn-run-all');
  const elProgressContainer = document.getElementById('progress-container');
  const elProgressFill = document.getElementById('progress-fill');
  const elProgressText = document.getElementById('progress-text');
  
  const elCountAll = document.getElementById('count-all');
  const elCountJim = document.getElementById('count-jim');
  const elCountGroup = document.getElementById('count-group');
  const elCountOther = document.getElementById('count-other');

  const elLightbox = document.getElementById('lightbox');
  const elLightboxImg = document.getElementById('lightbox-img');
  const elLightboxClose = document.getElementById('lightbox-close');

  const filterTabs = document.querySelectorAll('.tab');

  // Settings modal elements
  const elBtnSettingsGkey = document.getElementById('btn-settings-gkey');
  const elSettingsOverlay = document.getElementById('settings-overlay');
  const elInputGkey = document.getElementById('input-gkey');
  const elInputFolderid = document.getElementById('input-folderid');
  const elBtnSettingsCancel = document.getElementById('btn-settings-cancel');
  const elBtnSettingsSave = document.getElementById('btn-settings-save');

  // Application State
  let singleFiles = [];
  let testSetFiles = []; // Array of objects: { id, name, mimeType, thumbnailLink }
  let results = {}; // fileId -> { status, download, reason, peopleCount, isGroupPhoto, elapsedMs, targetSize, faces }
  let activeFilter = 'all';
  let isQueueRunning = false;

  // Initialize Lucide Icons
  lucide.createIcons();

  // Custom Alert dialog
  function showCustomAlert(title, message, type = 'info') {
    const elOverlay = document.getElementById('custom-alert-overlay');
    const elIcon = document.getElementById('custom-alert-icon');
    const elTitle = document.getElementById('custom-alert-title');
    const elMsg = document.getElementById('custom-alert-message');
    const elBtn = document.getElementById('custom-alert-btn');

    elIcon.className = 'custom-alert-icon ' + type;
    elBtn.className = 'custom-alert-btn ' + type;

    if (type === 'success') {
      elIcon.innerHTML = '🎉';
    } else if (type === 'error') {
      elIcon.innerHTML = '❌';
    } else {
      elIcon.innerHTML = '💡';
    }

    elTitle.textContent = title;
    elMsg.textContent = message;

    elOverlay.classList.add('active');

    return new Promise((resolve) => {
      const clickHandler = () => {
        elOverlay.classList.remove('active');
        elBtn.removeEventListener('click', clickHandler);
        resolve();
      };
      elBtn.addEventListener('click', clickHandler);
    });
  }

  // Load Initial Lists
  async function init() {
    try {
      const response = await fetch('/api/test-cloud/list');
      const data = await response.json();
      
      if (!data.success) {
        throw new Error(data.error || '無法獲取檔案清單');
      }

      // Display dynamic active cloud folder ID in header
      const elDisplayFolderId = document.getElementById('display-folder-id');
      if (elDisplayFolderId) {
        elDisplayFolderId.textContent = data.folderId || '1tKGyOG39jVLjEmTCAyrGlbcVJlm5SWlI';
      }

      singleFiles = data.single;
      testSetFiles = data.testSet;

      // Initialize results mapping
      testSetFiles.forEach(f => {
        results[f.id] = { status: 'pending' };
      });

      renderReferences();
      renderTestGrid();
      updateCounters();
    } catch (err) {
      showCustomAlert('初始化失敗', '掃描雲端測試目錄失敗: ' + err.message, 'error');
    }
  }

  // Render Jim Reference Images (Horizontal scroll)
  function renderReferences() {
    elRefScroll.innerHTML = '';
    
    if (singleFiles.length === 0) {
      elRefScroll.innerHTML = `
        <div style="color: var(--text-muted); font-size: 0.95rem; padding: 15px;">
          ⚠️ /single/ 目錄下無任何 JPG/PNG 相片！請先放入 Jim 的本機參考照片。
        </div>
      `;
      return;
    }

    singleFiles.forEach(file => {
      const card = document.createElement('div');
      card.className = 'ref-card';
      
      const img = document.createElement('img');
      img.src = `/single/${encodeURIComponent(file)}`;
      img.alt = file;
      
      img.addEventListener('click', () => {
        showLightbox(`/single/${encodeURIComponent(file)}`);
      });

      const span = document.createElement('span');
      span.textContent = file;

      card.appendChild(img);
      card.appendChild(span);
      elRefScroll.appendChild(card);
    });
  }

  // Filter and get files list
  function getFilteredFiles() {
    return testSetFiles.filter(file => {
      const res = results[file.id];
      if (activeFilter === 'all') return true;
      if (res.status !== 'done') return false;
      
      if (activeFilter === 'jim') {
        return res.download && !res.isGroupPhoto;
      }
      if (activeFilter === 'group') {
        return res.isGroupPhoto;
      }
      if (activeFilter === 'other') {
        return !res.download;
      }
      return true;
    });
  }

  // Render Test Grid
  function renderTestGrid() {
    const filesToRender = getFilteredFiles();
    elTestGrid.innerHTML = '';

    if (filesToRender.length === 0) {
      elTestGrid.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; color: var(--text-muted); padding: 60px 20px;">
          無符合此篩選條件的測試相片。
        </div>
      `;
      return;
    }

    filesToRender.forEach(file => {
      const res = results[file.id];
      
      const card = document.createElement('div');
      card.className = 'test-card';
      card.setAttribute('data-id', file.id);

      if (res.status === 'done') {
        if (res.isGroupPhoto) {
          card.classList.add('match-group');
        } else if (res.download) {
          card.classList.add('match-jim');
        }
      }

      const thumb = document.createElement('div');
      thumb.className = 'test-thumb';
      
      const img = document.createElement('img');
      const displayUrl = file.thumbnailLink ? file.thumbnailLink.replace(/=s\d+/, '=s300') : '/references/placeholder.png';
      img.src = displayUrl;
      img.alt = file.name;
      img.loading = 'lazy';
      
      img.addEventListener('click', () => {
        const zoomUrl = file.thumbnailLink ? file.thumbnailLink.replace(/=s\d+/, '=s1000') : displayUrl;
        showLightbox(zoomUrl);
      });
      thumb.appendChild(img);

      // Draw Jim bounding boxes on the card thumbnail overlay if similarity >= 0.42
      if (res.status === 'done' && res.faces && res.targetSize) {
        const [imgW, imgH] = res.targetSize;
        res.faces.forEach(face => {
          if (!face.isJim) return; // ONLY show bounding boxes for Jim!

          const [x1, y1, x2, y2] = face.bbox;
          const box = document.createElement('div');
          box.className = 'face-box';

          const leftPct = (x1 / imgW) * 100;
          const topPct = (y1 / imgH) * 100;
          const widthPct = ((x2 - x1) / imgW) * 100;
          const heightPct = ((y2 - y1) / imgH) * 100;

          box.style.left = `${leftPct}%`;
          box.style.top = `${topPct}%`;
          box.style.width = `${widthPct}%`;
          box.style.height = `${heightPct}%`;

          // Add similarity tooltip on hover
          const tooltip = document.createElement('span');
          tooltip.className = 'face-tooltip';
          tooltip.textContent = `Jim (相似度: ${face.similarity.toFixed(2)})`;
          box.appendChild(tooltip);

          thumb.appendChild(box);
        });
      }

      const badge = document.createElement('span');
      badge.className = 'status-badge';
      
      if (res.status === 'pending') {
        badge.className += ' badge-pending';
        badge.textContent = '⏳ 待辨識';
      } else if (res.status === 'running') {
        badge.className += ' badge-running';
        badge.textContent = '⚙️ 辨識中...';
      } else {
        if (res.isGroupPhoto) {
          badge.className += ' badge-group';
          badge.textContent = '👥 團體照';
        } else if (res.download) {
          badge.className += ' badge-jim';
          badge.textContent = '⭐ Jim';
        } else {
          badge.className += ' badge-other';
          badge.textContent = '👤 其他';
        }
      }
      thumb.appendChild(badge);
      card.appendChild(thumb);

      const info = document.createElement('div');
      info.className = 'test-info';

      const name = document.createElement('div');
      name.className = 'test-name';
      name.textContent = file.name;
      info.appendChild(name);

      const metricRow = document.createElement('div');
      metricRow.className = 'metric-row';

      let simScoreStr = '--';
      let scoreClass = '';
      if (res.status === 'done' && res.reason) {
        const match = res.reason.match(/相似度:\s*([0-9.]+)/) || res.reason.match(/最大相似度:\s*([0-9.]+)/);
        if (match) {
          const sim = parseFloat(match[1]);
          simScoreStr = sim.toFixed(2);
          if (sim >= 0.45) scoreClass = 'high-sim';
        }
      }

      metricRow.innerHTML = `
        <div>相似度: <span class="metric-val ${scoreClass}">${simScoreStr}</span></div>
        <div>人數: <span class="metric-val">${res.peopleCount !== undefined ? res.peopleCount : '--'}</span></div>
        <div>耗時: <span class="metric-val">${res.elapsedMs !== undefined ? res.elapsedMs + 'ms' : '--'}</span></div>
      `;
      info.appendChild(metricRow);

      const reasonBox = document.createElement('div');
      reasonBox.className = 'reason-box';
      reasonBox.textContent = res.reason || (res.status === 'running' ? '背景比對中...' : '尚未比對，等待啟動。');
      info.appendChild(reasonBox);

      const actions = document.createElement('div');
      actions.className = 'card-actions';

      const btnTest = document.createElement('button');
      btnTest.className = 'btn btn-primary btn-small';
      btnTest.innerHTML = '<i data-lucide="refresh-cw" style="width: 12px; height: 12px;"></i> 重新辨識';
      btnTest.disabled = isQueueRunning || res.status === 'running';
      
      btnTest.addEventListener('click', () => {
        runSingleTest(file);
      });

      actions.appendChild(btnTest);
      info.appendChild(actions);
      card.appendChild(info);
      
      elTestGrid.appendChild(card);
    });

    lucide.createIcons();
  }

  // Update Filters Badges Counters
  function updateCounters() {
    elCountAll.textContent = testSetFiles.length;
    
    let jimCount = 0;
    let groupCount = 0;
    let otherCount = 0;

    Object.values(results).forEach(res => {
      if (res.status === 'done') {
        if (res.isGroupPhoto) {
          groupCount++;
        } else if (res.download) {
          jimCount++;
        } else {
          otherCount++;
        }
      }
    });

    elCountJim.textContent = jimCount;
    elCountGroup.textContent = groupCount;
    elCountOther.textContent = otherCount;
  }

  // Run face recognition for a single cloud photo
  async function runSingleTest(file) {
    const cardEl = document.querySelector(`[data-id="${file.id}"]`);
    results[file.id] = { status: 'running' };
    
    if (cardEl) {
      const badge = cardEl.querySelector('.status-badge');
      badge.className = 'status-badge badge-running';
      badge.textContent = '⚙️ 辨識中...';
      const reason = cardEl.querySelector('.reason-box');
      reason.textContent = '背景比對中...';
      // Clear face boxes on re-run
      const existingBoxes = cardEl.querySelectorAll('.face-box');
      existingBoxes.forEach(box => box.remove());
    }

    try {
      const response = await fetch('/api/test-cloud/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileId: file.id, thumbnailLink: file.thumbnailLink })
      });
      const data = await response.json();

      if (!data.success) {
        throw new Error(data.error || '比對失敗');
      }

      results[file.id] = {
        status: 'done',
        download: data.result.download,
        reason: data.result.reason,
        peopleCount: data.result.peopleCount,
        isGroupPhoto: data.result.isGroupPhoto,
        elapsedMs: data.result.elapsedMs,
        targetSize: data.result.targetSize,
        faces: data.result.faces
      };
    } catch (err) {
      results[file.id] = {
        status: 'done',
        download: false,
        reason: `錯誤: ${err.message}`,
        peopleCount: 0,
        isGroupPhoto: false,
        elapsedMs: 0,
        targetSize: null,
        faces: []
      };
    }

    renderTestGrid();
    updateCounters();
  }

  // Run Batch Queue for all unanalyzed test photos (limit concurrency to 2)
  async function runBatchQueue() {
    if (isQueueRunning) return;
    
    isQueueRunning = true;
    elBtnRunAll.disabled = true;
    elProgressContainer.style.display = 'block';
    elProgressText.style.display = 'inline';

    const pendingFiles = testSetFiles.filter(f => results[f.id].status === 'pending');
    const totalToProcess = pendingFiles.length;
    let completedCount = 0;

    if (totalToProcess === 0) {
      showCustomAlert('提示', '所有相片都已經分析完成！', 'info');
      isQueueRunning = false;
      elBtnRunAll.disabled = false;
      return;
    }

    function updateProgress() {
      const pct = (completedCount / totalToProcess) * 100;
      elProgressFill.style.width = `${pct}%`;
      elProgressText.textContent = `${completedCount} / ${totalToProcess}`;
    }

    updateProgress();

    const CONCURRENCY = 2;
    let index = 0;

    async function worker() {
      while (index < pendingFiles.length) {
        const file = pendingFiles[index++];
        await runSingleTest(file);
        completedCount++;
        updateProgress();
      }
    }

    const workers = [];
    for (let i = 0; i < Math.min(CONCURRENCY, pendingFiles.length); i++) {
      workers.push(worker());
    }

    await Promise.all(workers);

    isQueueRunning = false;
    elBtnRunAll.disabled = false;
    elProgressContainer.style.display = 'none';
    elProgressText.style.display = 'none';
    
    showCustomAlert('辨識完成', '🎉 雲端相簿批次比對完成！', 'success');
  }

  // Lightbox Helpers
  function showLightbox(src) {
    elLightboxImg.src = src;
    elLightbox.style.display = 'flex';
  }

  elLightboxClose.addEventListener('click', () => {
    elLightbox.style.display = 'none';
  });

  elLightbox.addEventListener('click', (e) => {
    if (e.target === elLightbox) {
      elLightbox.style.display = 'none';
    }
  });

  // Settings modal logic: load parameters
  elBtnSettingsGkey.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/config');
      const configData = await res.json();
      elInputGkey.value = configData.googleApiKey || '';
      elInputFolderid.value = configData.testFolderId || '1tKGyOG39jVLjEmTCAyrGlbcVJlm5SWlI';
      elSettingsOverlay.classList.add('active');
    } catch (err) {
      showCustomAlert('錯誤', '無法獲取目前金鑰設定: ' + err.message, 'error');
    }
  });

  elBtnSettingsCancel.addEventListener('click', () => {
    elSettingsOverlay.classList.remove('active');
  });

  elBtnSettingsSave.addEventListener('click', async () => {
    const newKey = elInputGkey.value.trim();
    const newFolderId = elInputFolderid.value.trim();
    if (!newKey) {
      showCustomAlert('警告', 'Google API Key 不能為空', 'error');
      return;
    }
    if (!newFolderId) {
      showCustomAlert('警告', '雲端測試資料夾 ID 不能為空', 'error');
      return;
    }
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          googleApiKey: newKey, 
          testFolderId: newFolderId 
        })
      });
      const data = await res.json();
      if (data.success) {
        elSettingsOverlay.classList.remove('active');
        await showCustomAlert('儲存成功', '已成功更新測試參數，將重新載入雲端相簿。', 'success');
        location.reload();
      } else {
        throw new Error('儲存失敗');
      }
    } catch (err) {
      showCustomAlert('錯誤', '儲存設定失敗: ' + err.message, 'error');
    }
  });

  // Event Listeners
  elBtnRunAll.addEventListener('click', runBatchQueue);

  filterTabs.forEach(tab => {
    tab.addEventListener('click', (e) => {
      filterTabs.forEach(t => t.classList.remove('active'));
      e.target.classList.add('active');
      activeFilter = e.target.getAttribute('data-filter');
      renderTestGrid();
    });
  });

  // Start initialization
  init();
});
