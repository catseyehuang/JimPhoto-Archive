// Custom Alert Dialog helper
function showCustomAlert(title, message, type = 'info') {
  const elOverlay = document.getElementById('custom-alert-overlay');
  const elIcon = document.getElementById('custom-alert-icon');
  const elTitle = document.getElementById('custom-alert-title');
  const elMsg = document.getElementById('custom-alert-message');
  const elBtn = document.getElementById('custom-alert-btn');
  const elCancelBtn = document.getElementById('custom-alert-cancel-btn');

  if (!elOverlay) return Promise.resolve();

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

  if (elCancelBtn) elCancelBtn.style.display = 'none'; // Hide cancel for alert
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

// Custom Confirm Dialog helper returning true/false
function showCustomConfirm(title, message) {
  const elOverlay = document.getElementById('custom-alert-overlay');
  const elIcon = document.getElementById('custom-alert-icon');
  const elTitle = document.getElementById('custom-alert-title');
  const elMsg = document.getElementById('custom-alert-message');
  const elBtn = document.getElementById('custom-alert-btn');
  const elCancelBtn = document.getElementById('custom-alert-cancel-btn');

  if (!elOverlay) return Promise.resolve(false);

  elIcon.className = 'custom-alert-icon info';
  elIcon.innerHTML = '<i data-lucide="download-cloud" style="width: 36px; height: 36px; stroke-width: 2.5;"></i>';
  elBtn.className = 'custom-alert-btn info';

  elTitle.textContent = title;
  elMsg.textContent = message;

  if (elCancelBtn) elCancelBtn.style.display = 'block'; // Show cancel for confirm
  elOverlay.classList.add('active');
  
  if (window.lucide) {
    window.lucide.createIcons();
  }

  return new Promise((resolve) => {
    const cleanUp = (value) => {
      elOverlay.classList.remove('active');
      elBtn.removeEventListener('click', confirmHandler);
      if (elCancelBtn) elCancelBtn.removeEventListener('click', cancelHandler);
      resolve(value);
    };
    
    const confirmHandler = () => cleanUp(true);
    const cancelHandler = () => cleanUp(false);

    elBtn.addEventListener('click', confirmHandler);
    if (elCancelBtn) elCancelBtn.addEventListener('click', cancelHandler);
  });
}

// Global State
let config = null;
let currentSemesterIndex = 3; // Default to '二下學期' (index 3)
let currentSemesterData = { folders: [], summary: '' };
let activeFilter = 'all';
let selectedFolderId = 'all';
let activeTab = 'cloud'; // 'cloud' or 'local'

// AI Queue State
let aiQueue = [];
let aiActiveCount = 0;
let aiTotalCount = 0;
let isAnalyzing = false;
const MAX_CONCURRENT_AI = 2; // AI execution concurrency limit

// Backup Polling State
let backupPollInterval = null;
let currentBackupTaskId = null;

// DOM Elements
const elBtnSettings = document.getElementById('btn-settings');
const elBtnCloseSettings = document.getElementById('btn-close-settings');
const elSettingsModal = document.getElementById('settings-modal');
const elConfigForm = document.getElementById('config-form');
const elBtnSyncRef = document.getElementById('btn-sync-ref');
const elRefPreviewGrid = document.getElementById('ref-preview-grid');

const elSelectSemester = document.getElementById('select-semester');
const elSemesterSummary = document.getElementById('semester-summary');
const elScanStatusInfo = document.getElementById('scan-status-info');

const elBtnScan = document.getElementById('btn-scan');
const elBtnAiAnalyze = document.getElementById('btn-ai-analyze');
const elBtnAiAnalyzeAll = document.getElementById('btn-ai-analyze-all');
const elBtnBackupAll = document.getElementById('btn-backup-all');
const elSemesterSummaryContainer = document.getElementById('semester-summary-container');
const elBtnBackupStart = document.getElementById('btn-backup-start');

const elAiAnalyzeBtnContainer = document.getElementById('ai-analyze-btn-container');
const elBrowserHeaderDivider = document.getElementById('browser-header-divider');
const elFiltersRowContainer = document.getElementById('filters-row-container');

const elAiProgressContainer = document.getElementById('ai-progress-container');
const elAiProgressText = document.getElementById('ai-progress-text');
const elAiProgressFill = document.getElementById('ai-progress-fill');
const elAiCurrentFile = document.getElementById('ai-current-file');

const elSubfolderSelect = document.getElementById('subfolder-select');
const elFilterBtns = document.querySelectorAll('.filter-btn');
const elPhotosGrid = document.getElementById('photos-grid');
const elSelectAllWrap = document.getElementById('select-all-wrap');
const elCheckboxSelectAll = document.getElementById('checkbox-select-all');

const elBackupModal = document.getElementById('backup-modal');
const elBackupProgressFill = document.getElementById('backup-progress-fill');
const elBackupProgressPercent = document.getElementById('backup-progress-percent');
const elBackupProgressCount = document.getElementById('backup-progress-count');
const elBackupCurrentFile = document.getElementById('backup-current-file');
const elBackupLogBox = document.getElementById('backup-log-box');
const elBackupRunningActions = document.getElementById('backup-running-actions');
const elBtnCancelBackup = document.getElementById('btn-cancel-backup');
const elBackupDoneActions = document.getElementById('backup-done-actions');
const elBtnCloseBackup = document.getElementById('btn-close-backup');
const elBtnCancelAi = document.getElementById('btn-cancel-ai');

const elCompareModal = document.getElementById('compare-modal');
const elCompareLogBox = document.getElementById('compare-log-box');
const elBtnCompareBackup = document.getElementById('btn-compare-backup');
const elBtnCloseCompare = document.getElementById('btn-close-compare');

const elLightbox = document.getElementById('lightbox');
const elLightboxImg = document.getElementById('lightbox-img');
const elLightboxCaption = document.getElementById('lightbox-caption');
const elLightboxClose = document.querySelector('.lightbox-close');

const elTabCloud = document.getElementById('tab-cloud');
const elTabLocal = document.getElementById('tab-local');
const elLocalModeInfo = document.getElementById('local-mode-info');
const elFolderStatsInfo = document.getElementById('folder-stats-info');
const elSemesterDriveLink = document.getElementById('semester-drive-link');
const elArchiveAlert = document.getElementById('archive-alert');

// Local manual check overrides (persisted in memory for current view)
// Maps fileId -> true/false
const userOverrides = {};
const keepOriginalOverrides = {};

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
  lucide.createIcons();
  loadConfiguration();
  setupEventListeners();
  loadReferencesPreview();
});

// Setup Event Listeners
function setupEventListeners() {
  // Settings Modal
  elBtnSettings.addEventListener('click', () => {
    // Populate form fields
    if (config) {
      document.getElementById('googleApiKey').value = config.googleApiKey || '';
      document.getElementById('geminiApiKey').value = config.geminiApiKey || '';
      document.getElementById('jimReferenceFolderId').value = config.jimReferenceFolderId || '';
      document.getElementById('backupPath').value = config.backupPath || '';
    }
    elSettingsModal.classList.add('show');
  });

  elBtnCloseSettings.addEventListener('click', () => {
    elSettingsModal.classList.remove('show');
  });

  // Config Form Submission
  elConfigForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      googleApiKey: document.getElementById('googleApiKey').value.trim(),
      geminiApiKey: document.getElementById('geminiApiKey').value.trim(),
      jimReferenceFolderId: document.getElementById('jimReferenceFolderId').value.trim(),
      backupPath: document.getElementById('backupPath').value.trim()
    };

    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      
      if (data.success) {
        config = data.config;
        elSettingsModal.classList.remove('show');
        showCustomAlert('設定成功', '參數已儲存並同步寫入本機設定檔！', 'success');
        
        // Repopulate semesters select dropdown in case semesters was updated
        populateSemestersDropdown();
        switchSemester(currentSemesterIndex);
      } else {
        throw new Error('後端回傳儲存失敗');
      }
    } catch (err) {
      showCustomAlert('儲存失敗', `儲存設定錯誤: ${err.message}`, 'error');
    }
  });

  // Sync Reference Photos Button
  elBtnSyncRef.addEventListener('click', async () => {
    if (!config || !config.jimReferenceFolderId) {
      showCustomAlert('設定未完成', '請先點擊右上角「設定助手」填寫 Jim 參考相片路徑', 'error');
      elBtnSettings.click();
      return;
    }

    elBtnSyncRef.disabled = true;
    elBtnSyncRef.innerHTML = '<i class="animate-spin">🌀</i> 同步中...';

    try {
      const res = await fetch('/api/sync-references', { method: 'POST' });
      const data = await res.json();
      
      if (data.error) {
        showCustomAlert('同步失敗', data.error, 'error');
      } else {
        showCustomAlert('同步成功', `成功同步 ${data.count} 張 Jim 的參考照片！`, 'success');
        loadReferencesPreview();
      }
    } catch (err) {
      showCustomAlert('同步失敗', `同步參考照失敗: ${err.message}`, 'error');
    } finally {
      elBtnSyncRef.disabled = false;
      elBtnSyncRef.innerHTML = '<i data-lucide="refresh-cw"></i> 同步參考照片';
      lucide.createIcons();
    }
  });

  // Tab Switchers
  if (elTabCloud) {
    elTabCloud.addEventListener('click', () => {
      if (activeTab === 'cloud') return;
      activeTab = 'cloud';
      elTabCloud.classList.add('active');
      elTabLocal.classList.remove('active');
      
      // Update left control panel buttons visibility
      elBtnScan.classList.remove('hidden');
      elBtnAiAnalyzeAll.classList.remove('hidden');
      if (elBtnBackupAll) elBtnBackupAll.classList.remove('hidden');
      if (elLocalModeInfo) elLocalModeInfo.classList.add('hidden');

      // Update control card header
      const elControlCardHeader = document.querySelector('.control-card .card-header h3');
      if (elControlCardHeader) {
        elControlCardHeader.innerHTML = '<i data-lucide="play-circle"></i> 啟動流程';
        if (window.lucide) window.lucide.createIcons();
      }
      
      switchSemester(currentSemesterIndex);
    });
  }

  if (elTabLocal) {
    elTabLocal.addEventListener('click', () => {
      if (activeTab === 'local') return;
      activeTab = 'local';
      elTabLocal.classList.add('active');
      elTabCloud.classList.remove('active');
      
      // Update left control panel buttons visibility
      elBtnScan.classList.add('hidden');
      elBtnAiAnalyzeAll.classList.add('hidden');
      if (elBtnBackupAll) elBtnBackupAll.classList.add('hidden');
      if (elLocalModeInfo) elLocalModeInfo.classList.remove('hidden');

      // Update control card header
      const elControlCardHeader = document.querySelector('.control-card .card-header h3');
      if (elControlCardHeader) {
        elControlCardHeader.innerHTML = '<i data-lucide="info"></i> 本地檢視模式';
        if (window.lucide) window.lucide.createIcons();
      }
      
      switchSemester(currentSemesterIndex);
    });
  }

  // One-click Backup All Button
  if (elBtnBackupAll) {
    elBtnBackupAll.addEventListener('click', () => {
      startBackupProcess(true);
    });
  }

  // Semester Selector Dropdown Change Event
  elSelectSemester.addEventListener('change', (e) => {
    const index = parseInt(e.target.value);
    switchSemester(index);
  });

  // Helper to reload config from server
  async function loadConfigOnly() {
    try {
      const res = await fetch('/api/config');
      config = await res.json();
    } catch (err) {
      console.error('Error reloading config:', err);
    }
  }

  // Unified Semester Scan logic
  async function triggerSemesterScan() {
    if (!config || !config.googleApiKey) {
      showCustomAlert('設定未完成', '請先點擊右上角「設定助手」填寫 Google Drive API Key', 'error');
      elBtnSettings.click();
      return;
    }

    elBtnScan.disabled = true;
    elBtnScan.innerHTML = '<i class="animate-spin">🌀</i> 正在讀取雲端資料夾...';
    
    const elBtnForceScan = document.getElementById('btn-force-scan');
    if (elBtnForceScan) {
      elBtnForceScan.disabled = true;
      elBtnForceScan.innerHTML = '<i class="animate-spin">🌀</i> 嘗試連線中...';
    }

    const sem = config.semesters[currentSemesterIndex];
    try {
      const res = await fetch('/api/scan-semester', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ semesterId: sem.id })
      });
      const data = await res.json();
      if (data.error) {
        showCustomAlert('掃描錯誤', data.error, 'error');
        if (data.isOffline) {
          await loadConfigOnly();
          switchSemester(currentSemesterIndex);
        }
      } else {
        currentSemesterData = data;
        await loadConfigOnly();
        renderSemesterUI();
        showCustomAlert('掃描完成', `已成功同步雲端相簿資料結構！共掃描 ${data.folders.length} 個活動。`, 'success');
      }
    } catch (err) {
      showCustomAlert('掃描失敗', `連線服務錯誤: ${err.message}`, 'error');
    } finally {
      elBtnScan.disabled = false;
      elBtnScan.innerHTML = '<i data-lucide="scan"></i> 掃描雲端相簿';
      if (elBtnForceScan) {
        elBtnForceScan.disabled = false;
        elBtnForceScan.innerHTML = '<i data-lucide="unlock"></i> 解除封存並重新嘗試連線';
      }
      lucide.createIcons();
    }
  }

  // Scan Semester Button
  elBtnScan.addEventListener('click', triggerSemesterScan);

  // Force Scan / Retry Connection Button in offline alert
  const elBtnForceScan = document.getElementById('btn-force-scan');
  if (elBtnForceScan) {
    elBtnForceScan.addEventListener('click', triggerSemesterScan);
  }

  // Start AI Face Recognition Button
  elBtnAiAnalyze.addEventListener('click', startAIAnalysisQueue);
  if (elBtnAiAnalyzeAll) {
    elBtnAiAnalyzeAll.addEventListener('click', startAIAnalysisAllQueue);
  }

  // Start Backup Button
  elBtnBackupStart.addEventListener('click', () => startBackupProcess(false));

  // Select All Checkbox
  if (elCheckboxSelectAll) {
    elCheckboxSelectAll.addEventListener('change', (e) => {
      const isNowChecked = e.target.checked;
      const visibleFiles = getFilteredFiles();
      const targetFiles = visibleFiles.filter(f => !f.downloaded);
      targetFiles.forEach(file => {
        userOverrides[file.id] = isNowChecked;
      });
      renderPhotosGrid();
    });
  }

  // Subfolder Dropdown Filter
  elSubfolderSelect.addEventListener('change', (e) => {
    selectedFolderId = e.target.value;
    renderPhotosGrid();
  });

  // Filters Tabs Buttons
  elFilterBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
      elFilterBtns.forEach(b => b.classList.remove('active'));
      const activeBtn = e.target.closest('.filter-btn');
      activeBtn.classList.add('active');
      activeFilter = activeBtn.getAttribute('data-filter');
      renderPhotosGrid();
    });
  });

  // Lightbox Close
  elLightboxClose.addEventListener('click', () => {
    elLightbox.style.display = 'none';
    const elLightboxVideo = document.getElementById('lightbox-video');
    if (elLightboxVideo) {
      elLightboxVideo.pause();
      elLightboxVideo.src = '';
    }
  });

  elLightbox.addEventListener('click', (e) => {
    if (e.target === elLightbox) {
      elLightbox.style.display = 'none';
      const elLightboxVideo = document.getElementById('lightbox-video');
      if (elLightboxVideo) {
        elLightboxVideo.pause();
        elLightboxVideo.src = '';
      }
    }
  });

  // Backup Modal Close
  elBtnCloseBackup.addEventListener('click', () => {
    elBackupModal.classList.remove('show');
    if (backupPollInterval) clearInterval(backupPollInterval);
    // Reload state after downloads to update checkmarks and locking states
    switchSemester(currentSemesterIndex);
  });

  // Cancel Backup Button Click
  if (elBtnCancelBackup) {
    elBtnCancelBackup.addEventListener('click', async () => {
      if (!currentBackupTaskId) return;
      elBtnCancelBackup.disabled = true;
      elBtnCancelBackup.textContent = '正在中止...';
      try {
        const res = await fetch(`/api/backup/cancel/${currentBackupTaskId}`, {
          method: 'POST'
        });
        const data = await res.json();
        if (data.success) {
          appendLog('已向伺服器發送中止備份指令...');
        } else {
          appendLog(`無法中止備份: ${data.message}`);
          elBtnCancelBackup.disabled = false;
          elBtnCancelBackup.textContent = '中止備份';
        }
      } catch (err) {
        appendLog(`中止連線出錯: ${err.message}`);
        elBtnCancelBackup.disabled = false;
        elBtnCancelBackup.textContent = '中止備份';
      }
    });
  }

  // Cancel AI Button Click
  if (elBtnCancelAi) {
    elBtnCancelAi.addEventListener('click', () => {
      if (!isAnalyzing) return;
      aiQueue = []; // Clear the queue so no more requests are processed
      isAnalyzing = false;
      elAiCurrentFile.textContent = '正在中止人臉辨識...';
      elBtnCancelAi.disabled = true;
      elBtnCancelAi.textContent = '正在中止...';
    });
  }

  // Prevent accidental page leave/unload
  window.addEventListener('beforeunload', (e) => {
    if (isAnalyzing || backupPollInterval !== null) {
      e.preventDefault();
      e.returnValue = '有背景備份或辨識作業正在進行中，確定要離開嗎？';
    }
  });

  // Compare Backup Button Click
  if (elBtnCompareBackup) {
    elBtnCompareBackup.addEventListener('click', async () => {
      if (currentSemesterIndex === null || !config.semesters[currentSemesterIndex]) return;
      const semesterId = config.semesters[currentSemesterIndex].id;
      elBtnCompareBackup.disabled = true;
      elBtnCompareBackup.innerHTML = '<i data-lucide="loader-2" class="icon-spin"></i> 正在比對中...';
      if (window.lucide) window.lucide.createIcons();

      try {
        const res = await fetch('/api/backup/compare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ semesterId })
        });
        const data = await res.json();
        elBtnCompareBackup.disabled = false;
        elBtnCompareBackup.innerHTML = '<i data-lucide="arrow-left-right"></i> 比對備份差異 (在終端機顯示)';
        if (window.lucide) window.lucide.createIcons();

        if (data.success) {
          if (elCompareLogBox) {
            elCompareLogBox.textContent = data.reportText;
          }
          if (elCompareModal) {
            elCompareModal.classList.add('show');
          }
        } else {
          showCustomAlert('比對失敗', data.error || '無法執行比對。', 'error');
        }
      } catch (err) {
        elBtnCompareBackup.disabled = false;
        elBtnCompareBackup.innerHTML = '<i data-lucide="arrow-left-right"></i> 比對備份差異 (在終端機顯示)';
        if (window.lucide) window.lucide.createIcons();
        showCustomAlert('連線錯誤', `無法執行比對: ${err.message}`, 'error');
      }
    });
  }

  // Compare Modal Close
  if (elBtnCloseCompare) {
    elBtnCloseCompare.addEventListener('click', () => {
      if (elCompareModal) {
        elCompareModal.classList.remove('show');
      }
    });
  }
}

// Populate semesters select options
function populateSemestersDropdown() {
  if (!config || !config.semesters) return;
  elSelectSemester.innerHTML = '';
  config.semesters.forEach((sem, idx) => {
    const opt = document.createElement('option');
    opt.value = idx;
    opt.textContent = sem.name;
    elSelectSemester.appendChild(opt);
  });
}

// Load configurations
async function loadConfiguration() {
  try {
    const res = await fetch('/api/config');
    config = await res.json();
    populateSemestersDropdown();
    
    // Default to last index (二下學期)
    currentSemesterIndex = config.semesters.length > 3 ? 3 : 0;
    elSelectSemester.value = currentSemesterIndex;
    
    switchSemester(currentSemesterIndex);
  } catch (err) {
    console.error('Error loading configuration', err);
  }
}

// Load downloaded references preview
async function loadReferencesPreview() {
  try {
    const res = await fetch('/api/references');
    const data = await res.json();
    elRefPreviewGrid.innerHTML = '';
    
    if (data.files && data.files.length > 0) {
      data.files.forEach(file => {
        const wrap = document.createElement('div');
        wrap.className = 'ref-img-wrap';
        
        const img = document.createElement('img');
        img.src = file;
        img.alt = 'Jim Reference Face';
        img.addEventListener('click', () => showLightbox(file, 'Jim 參考照片'));

        wrap.appendChild(img);
        elRefPreviewGrid.appendChild(wrap);
      });
    } else {
      elRefPreviewGrid.innerHTML = '<div class="empty-ref-grid">尚未同步參考照片</div>';
    }
  } catch (err) {
    elRefPreviewGrid.innerHTML = '<div class="empty-ref-grid">讀取參考照片錯誤</div>';
  }
}

// Switch Semester View
async function switchSemester(index, keepFolderId = null, keepFilter = null) {
  currentSemesterIndex = index;
  const sem = config.semesters[index];
  
  // Update dropdown selection
  elSelectSemester.value = index;

  // Clear user overrides
  for (const key in userOverrides) {
    delete userOverrides[key];
  }
  for (const key in keepOriginalOverrides) {
    delete keepOriginalOverrides[key];
  }

  // Reset filter options
  activeFilter = keepFilter || 'all';
  elFilterBtns.forEach(b => {
    if (b.getAttribute('data-filter') === activeFilter) b.classList.add('active');
    else b.classList.remove('active');
  });

  // Reset dropdown and variables
  selectedFolderId = keepFolderId || 'all';
  elSubfolderSelect.innerHTML = '<option value="all">讀取中...</option>';
  elPhotosGrid.innerHTML = '<div class="empty-grid-message"><p>正在下載學期快取...</p></div>';

  // Load from backend
  try {
    const apiEndpoint = activeTab === 'cloud'
      ? `/api/semester-data/${sem.id}`
      : `/api/local-semester-data/${sem.id}`;
    const res = await fetch(apiEndpoint);
    const data = await res.json();
    currentSemesterData = data;
    renderSemesterUI();
    if (keepFolderId) {
      elSubfolderSelect.value = keepFolderId;
    }
  } catch (err) {
    console.error('Error loading semester cache data', err);
    currentSemesterData = { folders: [], summary: '' };
    renderSemesterUI();
  }
}

// Render Semester specific UI elements
function renderSemesterUI() {
  const hasData = currentSemesterData && currentSemesterData.folders && currentSemesterData.folders.length > 0;
  const sem = config.semesters[currentSemesterIndex];
  const isOffline = currentSemesterData && currentSemesterData.isOffline;

  // Control Google Drive link
  if (activeTab === 'cloud' && !isOffline && sem) {
    elSemesterDriveLink.style.display = 'inline-flex';
    elSemesterDriveLink.href = `https://drive.google.com/drive/folders/${sem.id}`;
  } else {
    elSemesterDriveLink.style.display = 'none';
  }

  // Control Archive Warning and scanning/recognition buttons visibility
  if (isOffline) {
    elArchiveAlert.classList.remove('hidden');
    elBtnScan.classList.add('hidden');
    if (elBtnAiAnalyzeAll) elBtnAiAnalyzeAll.classList.add('hidden');
    if (elBtnBackupAll) elBtnBackupAll.classList.add('hidden');
  } else {
    elArchiveAlert.classList.add('hidden');
    if (activeTab === 'cloud') {
      elBtnScan.classList.remove('hidden');
      if (elBtnAiAnalyzeAll) elBtnAiAnalyzeAll.classList.remove('hidden');
      if (elBtnBackupAll) elBtnBackupAll.classList.remove('hidden');
    }
  }

  if (elBtnBackupAll) {
    elBtnBackupAll.disabled = !hasData;
  }

  // Update status dot & text
  if (hasData) {
    let statusText = activeTab === 'cloud'
      ? `已讀取雲端共 ${currentSemesterData.folders.length} 個活動`
      : `已讀取本地共 ${currentSemesterData.folders.length} 個活動`;
    if (activeTab === 'cloud' && isOffline) {
      statusText = `已唯讀封存共 ${currentSemesterData.folders.length} 個活動`;
    }
    const dotClass = (activeTab === 'cloud' && isOffline) ? 'dot-yellow' : 'dot-green';
    
    elScanStatusInfo.innerHTML = `
      <span class="status-dot ${dotClass}"></span>
      <span class="status-text">${statusText}</span>
    `;
    if (elSemesterSummary) {
      elSemesterSummary.innerHTML = currentSemesterData.summary || '這個學期好像有很多精彩的活動喔！';
    }
    elBtnAiAnalyze.disabled = isOffline; // Disable individual analyze if offline
    if (elBtnAiAnalyzeAll) elBtnAiAnalyzeAll.disabled = isOffline;
    elBtnBackupStart.disabled = isOffline; // Disable backup if offline
    
    // Populate subfolder dropdown select
    elSubfolderSelect.innerHTML = '<option value="all">📁 全部活動資料夾</option>';
    currentSemesterData.folders.forEach(folder => {
      const opt = document.createElement('option');
      opt.value = folder.id;
      opt.textContent = `📁 ${folder.name}`;
      elSubfolderSelect.appendChild(opt);
    });
  } else {
    const statusText = activeTab === 'cloud' ? '尚未掃描此學期' : '本地無此學期之備份';
    elScanStatusInfo.innerHTML = `
      <span class="status-dot dot-red"></span>
      <span class="status-text">${statusText}</span>
    `;
    if (elSemesterSummary) {
      elSemesterSummary.innerHTML = activeTab === 'cloud'
        ? '尚未掃描此學期，請點擊左側「掃描雲端相簿」開啟精彩回憶！'
        : '本地無此學期之備份資料。請切換至「雲端模式」並點擊「一鍵全部備份」或「備份到我的空間」！';
    }
    elBtnAiAnalyze.disabled = true;
    if (elBtnAiAnalyzeAll) elBtnAiAnalyzeAll.disabled = true;
    elBtnBackupStart.disabled = true;
    elSubfolderSelect.innerHTML = '<option value="all">（無活動資料）</option>';
  }

  renderPhotosGrid();
}

// Get the files list based on filter
function getFilteredFiles() {
  if (!currentSemesterData || !currentSemesterData.folders) return [];

  let list = [];
  currentSemesterData.folders.forEach(folder => {
    if (selectedFolderId !== 'all' && folder.id !== selectedFolderId) return;

    // Collect images
    folder.images.forEach(img => {
      list.push({ ...img, type: 'image', folderId: folder.id, folderName: folder.name });
    });

    // Collect videos
    folder.videos.forEach(vid => {
      list.push({ ...vid, type: 'video', folderId: folder.id, folderName: folder.name });
    });
  });

  // Filter list
  return list.filter(file => {
    if (activeFilter === 'all') return true;
    if (activeFilter === 'video') return file.type === 'video';
    if (activeFilter === 'not-downloaded') return !file.downloaded;
    
    if (file.type === 'video') return false; // non-videos below

    if (activeFilter === 'jim') {
      return file.analyzed && file.isJim;
    }
    if (activeFilter === 'no-jim') {
      return file.analyzed && !file.isJim;
    }
    if (activeFilter === 'pending') {
      return !file.analyzed;
    }
    return true;
  });
}

// Calculate if a file should be downloaded based on AI output and user overrides
function getDownloadState(file) {
  if (userOverrides[file.id] !== undefined) {
    return userOverrides[file.id];
  }
  if (file.downloaded) {
    return false; // Already backed up: do not download again
  }
  return true; // Default to checked for all files
}

// Calculate if a file should keep original size (no compression) based on overrides and AI results
function getKeepOriginalState(file) {
  if (file.type === 'video') {
    return true; // Videos are always original
  }
  if (keepOriginalOverrides[file.id] !== undefined) {
    return keepOriginalOverrides[file.id];
  }
  if (file.analyzed) {
    return file.isJim === true; // Default to true if Jim is detected
  }
  return false; // Default to false (compress) for other images
}

// Update Filter counts dynamically based on current folder selection
function updateFilterCounts() {
  if (!currentSemesterData || !currentSemesterData.folders) return;

  let allCount = 0;
  let jimCount = 0;
  let videoCount = 0;
  let otherCount = 0;
  let pendingCount = 0;
  let notDownloadedCount = 0;

  currentSemesterData.folders.forEach(folder => {
    if (selectedFolderId !== 'all' && folder.id !== selectedFolderId) return;

    // Images
    folder.images.forEach(img => {
      allCount++;
      if (!img.analyzed) {
        pendingCount++;
      } else if (img.isJim) {
        jimCount++;
      } else {
        otherCount++;
      }
      if (!img.downloaded) {
        notDownloadedCount++;
      }
    });

    // Videos
    folder.videos.forEach(vid => {
      allCount++;
      videoCount++;
      if (!vid.downloaded) {
        notDownloadedCount++;
      }
    });
  });

  const elCountAll = document.getElementById('count-all');
  const elCountJim = document.getElementById('count-jim');
  const elCountVideo = document.getElementById('count-video');
  const elCountNoJim = document.getElementById('count-no-jim');
  const elCountPending = document.getElementById('count-pending');
  const elCountNotDownloaded = document.getElementById('count-not-downloaded');

  if (elCountAll) elCountAll.textContent = allCount;
  if (elCountJim) elCountJim.textContent = jimCount;
  if (elCountVideo) elCountVideo.textContent = videoCount;
  if (elCountNoJim) elCountNoJim.textContent = otherCount;
  if (elCountPending) elCountPending.textContent = pendingCount;
  if (elCountNotDownloaded) elCountNotDownloaded.textContent = notDownloadedCount;
}

// Render Photos Grid
function renderPhotosGrid() {
  updateFilterCounts();
  elPhotosGrid.innerHTML = '';

  // Calculate size statistics
  let totalBytes = 0;
  let totalFilesCount = 0;

  const getFileSize = (item) => {
    if (item.downloaded && item.localSize) {
      return parseFloat(item.localSize);
    }
    return parseFloat(item.size || 0);
  };
  
  if (currentSemesterData && currentSemesterData.folders) {
    if (selectedFolderId === 'all') {
      // Semester total size
      currentSemesterData.folders.forEach(folder => {
        folder.images.forEach(img => {
          totalBytes += getFileSize(img);
          totalFilesCount++;
        });
        folder.videos.forEach(vid => {
          totalBytes += getFileSize(vid);
          totalFilesCount++;
        });
      });
      const sizeMB = (totalBytes / (1024 * 1024)).toFixed(2);
      if (elFolderStatsInfo) {
        elFolderStatsInfo.innerHTML = `🎓 學期總大小: <span style="color: var(--primary-color);">${sizeMB} MB</span> (${totalFilesCount} 個檔案)`;
        elFolderStatsInfo.classList.remove('hidden');
      }
    } else {
      // Single folder size
      const folder = currentSemesterData.folders.find(f => f.id === selectedFolderId || `folder_local_${f.name}` === selectedFolderId);
      if (folder) {
        folder.images.forEach(img => {
          totalBytes += getFileSize(img);
          totalFilesCount++;
        });
        folder.videos.forEach(vid => {
          totalBytes += getFileSize(vid);
          totalFilesCount++;
        });
      }
      const sizeMB = (totalBytes / (1024 * 1024)).toFixed(2);
      if (elFolderStatsInfo) {
        elFolderStatsInfo.innerHTML = `📂 資料夾大小: <span style="color: var(--primary-color);">${sizeMB} MB</span> (${totalFilesCount} 個檔案)`;
        elFolderStatsInfo.classList.remove('hidden');
      }
    }
  } else {
    if (elFolderStatsInfo) elFolderStatsInfo.classList.add('hidden');
  }

  let files = getFilteredFiles();
  if (selectedFolderId === 'all') {
    if (elSemesterSummaryContainer) elSemesterSummaryContainer.style.display = 'block';
    if (elAiAnalyzeBtnContainer) elAiAnalyzeBtnContainer.classList.add('hidden');
    if (elBrowserHeaderDivider) elBrowserHeaderDivider.classList.remove('hidden');
    if (elFiltersRowContainer) elFiltersRowContainer.classList.add('hidden');

    // Filter files to only show isJIM photos and all videos
    files = files.filter(file => {
      if (file.type === 'video') return true;
      return file.analyzed && file.isJim === true;
    });

    // Hide select all checkbox & backup action bar when 'all' is selected
    if (elSelectAllWrap) elSelectAllWrap.classList.add('hidden');
    const elBackupActionBar = document.getElementById('backup-action-bar');
    if (elBackupActionBar) {
      elBackupActionBar.classList.add('hidden');
    }
  } else {
    if (elSemesterSummaryContainer) elSemesterSummaryContainer.style.display = 'none';
    if (elAiAnalyzeBtnContainer) {
      if (activeTab === 'cloud') elAiAnalyzeBtnContainer.classList.remove('hidden');
      else elAiAnalyzeBtnContainer.classList.add('hidden');
    }
    if (elBrowserHeaderDivider) elBrowserHeaderDivider.classList.remove('hidden');
    if (elFiltersRowContainer) elFiltersRowContainer.classList.remove('hidden');

    // Show select all checkbox only in cloud mode
    if (elSelectAllWrap) {
      if (activeTab === 'cloud') elSelectAllWrap.classList.remove('hidden');
      else elSelectAllWrap.classList.add('hidden');
    }
  }
  if (files.length === 0) {
    elPhotosGrid.innerHTML = `
      <div class="empty-grid-message">
        <i data-lucide="image-off" class="empty-icon"></i>
        <p>沒有符合篩選條件的照片或影片</p>
      </div>
    `;
    lucide.createIcons();

    // Reset select all checkbox
    if (elCheckboxSelectAll) {
      elCheckboxSelectAll.checked = false;
      elCheckboxSelectAll.disabled = true;
    }
    return;
  }

  // Update Select All checkbox state dynamically
  const checkableFiles = files.filter(f => !f.downloaded);
  if (elCheckboxSelectAll) {
    if (checkableFiles.length === 0) {
      elCheckboxSelectAll.checked = false;
      elCheckboxSelectAll.disabled = true;
    } else {
      elCheckboxSelectAll.disabled = false;
      const allChecked = checkableFiles.every(f => getDownloadState(f));
      elCheckboxSelectAll.checked = allChecked;
    }
  }

  files.forEach(file => {
    const card = document.createElement('div');
    const isChecked = getDownloadState(file);
    
    card.className = 'photo-card';
    card.setAttribute('data-id', file.id);

    if (file.analyzed && file.isJim) {
      card.classList.add('is-jim');
    }
    if (isChecked && activeTab === 'cloud') {
      card.classList.add('checked');
    } else {
      card.classList.add('excluded');
    }
    if (file.downloaded) {
      card.classList.add('download-locked');
    }

    // Thumbnail Area
    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'photo-thumb-wrap';
    
    let mediaEl;
    const isVideo = file.type === 'video';
    const isLocalVideo = isVideo && (activeTab === 'local' || file.downloaded);
    
    let displayUrl = '/references/placeholder.png';
    if (activeTab === 'local') {
      displayUrl = file.thumbnailLink || '/references/placeholder.png';
    } else {
      if (file.downloaded) {
        const semesterName = config.semesters[currentSemesterIndex].name;
        displayUrl = `/local-media/${encodeURIComponent(semesterName)}/${encodeURIComponent(file.folderName)}/${encodeURIComponent(file.name)}`;
      } else if (file.thumbnailLink) {
        const semesterName = config.semesters[currentSemesterIndex].name;
        const folderId = file.folderId;
        const fileId = file.id;
        displayUrl = `/api/proxy-thumbnail?semesterName=${encodeURIComponent(semesterName)}&folderId=${encodeURIComponent(folderId)}&fileId=${encodeURIComponent(fileId)}&size=300`;
      }
    }
    
    if (isLocalVideo) {
      mediaEl = document.createElement('video');
      mediaEl.src = displayUrl;
      mediaEl.preload = 'metadata';
      mediaEl.muted = true;
      mediaEl.playsInline = true;
      mediaEl.style.width = '100%';
      mediaEl.style.height = '100%';
      mediaEl.style.objectFit = 'cover';
      mediaEl.style.display = 'block';
    } else {
      mediaEl = document.createElement('img');
      mediaEl.src = displayUrl;
      mediaEl.alt = file.name;
      mediaEl.loading = 'lazy';
    }
    
    // Lightbox zoom / play on thumbnail click
    thumbWrap.addEventListener('click', (e) => {
      if (e.target.closest('.face-box')) return;
      
      let zoomUrl = displayUrl;
      if (isVideo) {
        if (activeTab === 'local' || file.downloaded) {
          zoomUrl = displayUrl;
        } else {
          zoomUrl = `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media&key=${config.googleApiKey}&supportsAllDrives=true`;
        }
      } else {
        if (activeTab === 'cloud' && file.thumbnailLink) {
          const semesterName = config.semesters[currentSemesterIndex].name;
          const folderId = file.folderId;
          const fileId = file.id;
          zoomUrl = `/api/proxy-thumbnail?semesterName=${encodeURIComponent(semesterName)}&folderId=${encodeURIComponent(folderId)}&fileId=${encodeURIComponent(fileId)}&size=1000`;
        } else if (activeTab === 'local' && file.thumbnailLink) {
          zoomUrl = file.thumbnailLink;
        }
      }
      
      showLightbox(zoomUrl, `${file.folderName || ''} / ${file.name}`, isVideo);
    });

    thumbWrap.appendChild(mediaEl);

    // Bounding Box Overlay for Jim (similarity >= 0.45)
    if (file.analyzed && file.faces && file.targetSize) {
      const [imgW, imgH] = file.targetSize;
      file.faces.forEach(face => {
        if (!face.isJim) return; // ONLY render bounding boxes for Jim!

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

        thumbWrap.appendChild(box);
      });
    }

    // Video Overlay icon
    if (file.type === 'video') {
      const vidOverlay = document.createElement('div');
      vidOverlay.className = 'video-overlay';
      vidOverlay.innerHTML = '<div class="video-play-btn">🎥</div>';
      thumbWrap.appendChild(vidOverlay);
    }

    // Downloaded Badge Indicator (Top Left)
    if (file.downloaded && activeTab === 'cloud') {
      const lockBadge = document.createElement('div');
      lockBadge.className = 'downloaded-badge';
      lockBadge.title = '已下載備份';
      lockBadge.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 14px; height: 14px; display: block;"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>`;
      thumbWrap.appendChild(lockBadge);
    }

    // Badge Label directly inside thumbWrap (Right top absolute positioning)
    const badge = document.createElement('span');
    badge.className = 'badge';
    
    if (file.type === 'video') {
      badge.className += ' badge-video';
      badge.textContent = '🎥 影片';
    } else if (file.analyzed) {
      if (file.isJim) {
        badge.className += ' badge-jim';
        badge.textContent = '✨ Jim';
      } else {
        badge.className += ' badge-no-jim';
        badge.textContent = '👤 其他';
      }
    } else {
      badge.className += ' badge-pending';
      badge.textContent = '⏳ 待辨識';
    }

    // Make badge interactive if it is an image to manually override tag
    if (file.type === 'image') {
      badge.style.cursor = 'pointer';
      badge.title = '點擊切換主角標記 (Jim / 其他)';
      badge.addEventListener('click', (e) => {
        e.stopPropagation(); // Prevent opening lightbox zoom
        togglePhotoIsJim(file, badge, card);
      });
    }
    
    thumbWrap.appendChild(badge);
    card.appendChild(thumbWrap);

    // Footer Info Box
    const info = document.createElement('div');
    info.className = 'photo-card-info';
    
    const name = document.createElement('div');
    name.className = 'photo-name';
    name.textContent = file.name;
    info.appendChild(name);

    // Extract and format date
    let dateStr = '--';
    const rawTime = (file.imageMediaMetadata && file.imageMediaMetadata.time) || file.createdTime;
    if (rawTime) {
      if (rawTime.includes(':') && rawTime.includes(' ') && !rawTime.includes('-')) {
        // e.g. "2026:06:29 09:18:08" -> "2026/06/29 09:18"
        const parts = rawTime.split(' ');
        const datePart = parts[0].replace(/:/g, '/');
        const timePart = parts[1] ? parts[1].substring(0, 5) : '';
        dateStr = timePart ? `${datePart} ${timePart}` : datePart;
      } else {
        try {
          const d = new Date(rawTime);
          if (!isNaN(d.getTime())) {
            const yyyy = d.getFullYear();
            const mm = String(d.getMonth() + 1).padStart(2, '0');
            const dd = String(d.getDate()).padStart(2, '0');
            const hh = String(d.getHours()).padStart(2, '0');
            const min = String(d.getMinutes()).padStart(2, '0');
            dateStr = `${yyyy}/${mm}/${dd} ${hh}:${min}`;
          }
        } catch(e) {}
      }
    }

    // Create a subtitle element for date right under the name
    const dateSub = document.createElement('div');
    dateSub.className = 'photo-date-sub';
    dateSub.textContent = `📅 ${dateStr}`;
    info.appendChild(dateSub);

    // Create a subtitle element for folder name right under the date
    const folderSub = document.createElement('div');
    folderSub.className = 'photo-folder-sub';
    folderSub.textContent = `📁 ${file.folderName || ''}`;
    info.appendChild(folderSub);

    // Bbox Similarity / Info row: 相似度: 0.57、人數: 8、大小: X MB
    const metricRow = document.createElement('div');
    metricRow.className = 'metric-row';

    let simStr = '--';
    let countStr = '--';
    let scoreClass = '';
    if (file.analyzed) {
      const sim = file.similarity || 0;
      simStr = sim.toFixed(2);
      if (sim >= 0.45) scoreClass = 'high-sim';
      if (file.faces) countStr = file.faces.length;
    }
    let sizeInMB = '-- MB';
    if (activeTab === 'local') {
      sizeInMB = file.localSize ? (parseFloat(file.localSize) / (1024 * 1024)).toFixed(2) + ' MB' : '-- MB';
    } else {
      sizeInMB = file.size ? (parseFloat(file.size) / (1024 * 1024)).toFixed(2) + ' MB' : '-- MB';
    }
    
    let reasonTextStr = '尚未比對，等待啟動。';
    if (file.type === 'video') {
      reasonTextStr = '影片檔案已預設勾選直接下載。';
    } else if (file.analyzed) {
      if (file.isJim) {
        reasonTextStr = `偵測到 Jim (相似度: ${file.similarity.toFixed(2)})`;
      } else {
        reasonTextStr = `未偵測到 Jim (最大相似度: ${(file.similarity || 0).toFixed(2)})`;
      }
    }

    const infoIconSvg = `<svg class="info-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width: 14px; height: 14px; display: inline-block; vertical-align: middle; color: var(--text-muted);"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;

    metricRow.innerHTML = `
      <div>相似度: <span class="metric-val ${scoreClass}">${simStr}</span>
        <span class="info-tooltip-wrapper">
          ${infoIconSvg}
          <span class="info-tooltip-text">${reasonTextStr}</span>
        </span>
      </div>
      <div>人數: <span class="metric-val">${countStr}</span></div>
      <div style="grid-column: span 2;">大小: <span class="metric-val">${sizeInMB}</span></div>
    `;
    info.appendChild(metricRow);



    // Control Checkbox and Actions Row (only in cloud mode)
    if (activeTab === 'cloud') {
      const ctrlRow = document.createElement('div');
      ctrlRow.className = 'card-control-row';

      const checkboxLabel = document.createElement('label');
      checkboxLabel.className = 'download-checkbox-label';
      
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = isChecked;
      input.disabled = file.downloaded === true; // Lock already downloaded items
      
      input.addEventListener('change', (e) => {
        const isNowChecked = e.target.checked;
        userOverrides[file.id] = isNowChecked;
        if (isNowChecked) {
          card.classList.add('checked');
          card.classList.remove('excluded');
        } else {
          card.classList.remove('checked');
          card.classList.add('excluded');
        }
      });

      const checkVisual = document.createElement('span');
      checkVisual.className = 'checkbox-visual';

      checkboxLabel.appendChild(input);
      checkboxLabel.appendChild(checkVisual);
      checkboxLabel.appendChild(document.createTextNode(' 下載此檔'));
      ctrlRow.appendChild(checkboxLabel);

      // Keep Original checkbox (only for images, videos are always original)
      if (file.type === 'image') {
        const keepOriginal = getKeepOriginalState(file);
        const originalLabel = document.createElement('label');
        originalLabel.className = 'download-checkbox-label';
        
        const originalInput = document.createElement('input');
        originalInput.type = 'checkbox';
        originalInput.checked = keepOriginal;
        originalInput.disabled = file.downloaded === true;
        
        originalInput.addEventListener('change', (e) => {
          keepOriginalOverrides[file.id] = e.target.checked;
        });
        
        const originalVisual = document.createElement('span');
        originalVisual.className = 'checkbox-visual';
        
        originalLabel.appendChild(originalInput);
        originalLabel.appendChild(originalVisual);
        originalLabel.appendChild(document.createTextNode(' 保留原始'));
        ctrlRow.appendChild(originalLabel);
      }

      // Single photo actions container (only for images)
      if (file.type === 'image') {
        const btnContainer = document.createElement('div');
        btnContainer.className = 'card-buttons-row';
        btnContainer.style.display = 'flex';
        btnContainer.style.justifyContent = 'space-between';
        btnContainer.style.width = '100%';
        btnContainer.style.marginTop = '8px';
        btnContainer.style.gap = '8px';

        // Re-download button (blue)
        const btnReDownload = document.createElement('button');
        btnReDownload.className = 'btn btn-primary btn-small';
        btnReDownload.style.padding = '6px 12px';
        btnReDownload.style.fontSize = '0.8rem';
        btnReDownload.innerHTML = '📥 重新下載';
        btnReDownload.addEventListener('click', (e) => {
          e.stopPropagation();
          runSinglePhotoDownload(file);
        });

        // Re-run recognition button
        const btnReRun = document.createElement('button');
        btnReRun.className = 'btn btn-utility btn-small';
        btnReRun.style.padding = '6px 12px';
        btnReRun.style.fontSize = '0.8rem';
        btnReRun.innerHTML = '🔄 重新辨識';
        btnReRun.disabled = isAnalyzing;
        btnReRun.addEventListener('click', (e) => {
          e.stopPropagation();
          runSinglePhotoAnalysis(file);
        });

        btnContainer.appendChild(btnReDownload);
        btnContainer.appendChild(btnReRun);
        ctrlRow.appendChild(btnContainer);
      }

      info.appendChild(ctrlRow);
    }

    card.appendChild(info);
    elPhotosGrid.appendChild(card);
  });

  // Toggle backup action bar visibility based on checked files availability (only in cloud mode)
  const hasCheckedFiles = files.some(file => getDownloadState(file));
  const elBackupActionBar = document.getElementById('backup-action-bar');
  if (elBackupActionBar) {
    if (activeTab === 'cloud' && hasCheckedFiles) {
      elBackupActionBar.classList.remove('hidden');
    } else {
      elBackupActionBar.classList.add('hidden');
    }
  }
}

// Lightbox modal trigger
function showLightbox(src, caption, isVideo = false) {
  const elLightboxImg = document.getElementById('lightbox-img');
  const elLightboxVideo = document.getElementById('lightbox-video');
  
  if (isVideo) {
    if (elLightboxImg) elLightboxImg.style.display = 'none';
    if (elLightboxVideo) {
      elLightboxVideo.src = src;
      elLightboxVideo.style.display = 'block';
      elLightboxVideo.play().catch(e => console.warn('Auto play video failed:', e.message));
    }
  } else {
    if (elLightboxVideo) {
      elLightboxVideo.style.display = 'none';
      elLightboxVideo.pause();
      elLightboxVideo.src = '';
    }
    if (elLightboxImg) {
      elLightboxImg.src = src;
      elLightboxImg.style.display = 'block';
    }
  }
  
  elLightboxCaption.textContent = caption;
  elLightbox.style.display = 'block';
}

// Toggle photo isJim state manually and update backend database
async function togglePhotoIsJim(file, badgeEl, cardEl) {
  if (file.type === 'video') return; // Cannot toggle video

  const currentIsJim = file.analyzed && file.isJim === true;
  const newIsJim = !currentIsJim;

  try {
    badgeEl.style.opacity = '0.5';
    
    const response = await fetch('/api/update-image-tag', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        semesterId: config.semesters[currentSemesterIndex].id,
        folderName: file.folderName,
        fileId: file.id,
        isJim: newIsJim,
        analyzed: true
      })
    });

    const result = await response.json();
    if (!result.success) {
      throw new Error(result.error || '無法更新標記');
    }

    // Update local copy inside list
    file.isJim = newIsJim;
    file.analyzed = true;

    // Find and update original source-of-truth object in currentSemesterData
    if (currentSemesterData && currentSemesterData.folders) {
      const originalFolder = currentSemesterData.folders.find(f => f.id === file.folderId);
      if (originalFolder) {
        const originalItem = originalFolder.images.find(img => img.id === file.id);
        if (originalItem) {
          originalItem.isJim = newIsJim;
          originalItem.analyzed = true;
        }
      }
    }

    // Update Badge UI in place
    badgeEl.className = 'badge ' + (newIsJim ? 'badge-jim' : 'badge-no-jim');
    badgeEl.textContent = newIsJim ? '✨ Jim' : '👤 其他';
    badgeEl.style.opacity = '1';

    // Update AI Reason / Caption
    const reasonEl = cardEl.querySelector('.ai-reason');
    if (reasonEl) {
      reasonEl.textContent = newIsJim ? '手動標記：包含 Jim' : '手動標記：不包含 Jim';
    }

    // Update Similarity / Faces Count metric values
    const metricVals = cardEl.querySelectorAll('.metric-row .metric-val');
    if (metricVals.length >= 2) {
      metricVals[0].textContent = '手動';
      metricVals[0].className = 'metric-val score-high';
    }

    // Update Keep Original checkbox state (if it hasn't been manually overridden by user)
    if (keepOriginalOverrides[file.id] === undefined) {
      const checkboxes = cardEl.querySelectorAll('.download-checkbox-label input[type="checkbox"]');
      if (checkboxes.length >= 2) {
        const originalInput = checkboxes[1];
        originalInput.checked = newIsJim;
      }
    }

    // Update filter count buttons above grid
    updateFilterCounts();

    // Hide card if it doesn't match activeFilter anymore
    if (activeFilter === 'jim' && !newIsJim) {
      cardEl.style.display = 'none';
    } else if (activeFilter === 'no-jim' && newIsJim) {
      cardEl.style.display = 'none';
    }
  } catch (err) {
    badgeEl.style.opacity = '1';
    showCustomAlert('錯誤', `手動切換標記失敗: ${err.message}`, 'error');
  }
}

// Run single photo re-download
async function runSinglePhotoDownload(file) {
  const confirmMsg = `確定要重新下載相片「${file.name}」嗎？\n(這將會重新從雲端下載並覆蓋本地檔案)`;
  const confirmed = await showCustomConfirm('確認重新下載', confirmMsg);
  if (!confirmed) return;

  // Open Backup Modal Overlay
  elBackupModal.classList.add('show');
  elBackupDoneActions.classList.add('hidden');
  if (elBackupRunningActions) {
    elBackupRunningActions.classList.remove('hidden');
  }
  if (elBtnCancelBackup) {
    elBtnCancelBackup.disabled = false;
    elBtnCancelBackup.textContent = '中止備份';
  }
  elBackupProgressFill.style.width = '0%';
  elBackupProgressPercent.textContent = '0%';
  elBackupProgressCount.textContent = `0 / 1`;
  elBackupCurrentFile.textContent = '正在啟動單張相片下載...';
  elBackupLogBox.innerHTML = '';

  const filesToDownload = [{
    fileId: file.id,
    fileName: file.name,
    folderName: file.folderName,
    isVideo: false,
    keepOriginal: getKeepOriginalState(file)
  }];

  try {
    const res = await fetch('/api/backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        semesterId: config.semesters[currentSemesterIndex].id,
        filesToDownload
      })
    });
    const data = await res.json();
    
    if (data.error) {
      appendLog(`啟動下載錯誤: ${data.error}`);
      elBackupCurrentFile.textContent = '下載啟動失敗。';
      if (elBackupRunningActions) elBackupRunningActions.classList.add('hidden');
      elBackupDoneActions.classList.remove('hidden');
    } else {
      pollBackupStatus(data.taskId);
    }
  } catch (err) {
    appendLog(`連線至後端服務失敗: ${err.message}`);
    elBackupCurrentFile.textContent = '連線伺服器失敗。';
    if (elBackupRunningActions) elBackupRunningActions.classList.add('hidden');
    elBackupDoneActions.classList.remove('hidden');
  }
}

// Run single image face recognition
async function runSinglePhotoAnalysis(file) {
  const cardEl = document.querySelector(`[data-id="${file.id}"]`);
  if (cardEl) {
    const badge = cardEl.querySelector('.badge');
    badge.className = 'badge badge-running';
    badge.textContent = '⚙️ 辨識中...';
    // Clear face box overlays on re-run
    const faceBoxes = cardEl.querySelectorAll('.face-box');
    faceBoxes.forEach(box => box.remove());
  }

  try {
    const res = await fetch('/api/analyze-photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        semesterName: config.semesters[currentSemesterIndex].name,
        folderId: file.folderId,
        fileId: file.id
      })
    });
    const data = await res.json();
    if (data.success && data.result) {
      // Find item in state and replace
      const folder = currentSemesterData.folders.find(f => f.id === file.folderId);
      let targetImg = null;
      if (folder) {
        const img = folder.images.find(i => i.id === file.id);
        if (img) {
          img.analyzed = true;
          img.isJim = data.result.download;
          img.targetSize = data.result.targetSize;
          img.faces = data.result.faces;
          
          let maxSim = 0.0;
          if (data.result.faces && data.result.faces.length > 0) {
            maxSim = Math.max(...data.result.faces.map(f => f.similarity));
          }
          img.similarity = maxSim;
          targetImg = img;
        }
      }
      const similarityStr = targetImg ? targetImg.similarity.toFixed(2) : '0.00';
      showCustomAlert('分析完成', `單張相片 AI 辨識完成！相似度分數: ${similarityStr}`, 'success');
    } else {
      throw new Error(data.error || '後端辨識失敗');
    }
  } catch (err) {
    showCustomAlert('辨識錯誤', `手動比對相片出錯: ${err.message}`, 'error');
  } finally {
    renderPhotosGrid();
  }
}

// -----------------------------------------------------------------------------
// AI Queue Processor Logic
// -----------------------------------------------------------------------------
function startAIAnalysisQueue() {
  if (isAnalyzing) return;

  if (selectedFolderId === 'all') {
    showCustomAlert('提示', '請先選擇一個特定的活動資料夾以進行人臉辨識！', 'info');
    return;
  }

  const folder = currentSemesterData.folders.find(f => f.id === selectedFolderId);
  if (!folder) {
    showCustomAlert('錯誤', '找不到選定的活動資料夾資料。', 'error');
    return;
  }

  // Gather only UNANALYZED images (analyzed === false) in this folder
  aiQueue = [];
  folder.images.forEach(img => {
    if (!img.analyzed) {
      aiQueue.push({
        semesterName: config.semesters[currentSemesterIndex].name,
        folderId: folder.id,
        folderName: folder.name,
        fileId: img.id,
        name: img.name
      });
    }
  });

  if (aiQueue.length === 0) {
    showCustomAlert('提示', '該活動資料夾內的所有相片均已辨識完成。✨', 'info');
    return;
  }

  aiTotalCount = aiQueue.length;
  aiActiveCount = 0;
  isAnalyzing = true;

  // Show UI Progress container (Modal)
  elAiProgressContainer.classList.add('show');
  if (elBtnCancelAi) {
    elBtnCancelAi.disabled = false;
    elBtnCancelAi.textContent = '中止辨識';
  }
  updateAIProgressUI();

  // Disable buttons while running
  elBtnAiAnalyze.disabled = true;
  if (elBtnAiAnalyzeAll) elBtnAiAnalyzeAll.disabled = true;
  elBtnScan.disabled = true;

  // Start concurrent consumers
  for (let i = 0; i < Math.min(MAX_CONCURRENT_AI, aiQueue.length); i++) {
    processNextAIQueueItem();
  }
}

async function processNextAIQueueItem() {
  if (aiQueue.length === 0 || !isAnalyzing) {
    if (aiActiveCount === 0) {
      // Completed all
      isAnalyzing = false;
      
      const wasCancelled = elBtnCancelAi && elBtnCancelAi.disabled; // Cancel button was disabled during cancellation
      if (wasCancelled) {
        showCustomAlert('已中止辨識', '人臉辨識已手動中止。', 'info');
        if (elBtnCancelAi) {
          elBtnCancelAi.disabled = false;
          elBtnCancelAi.textContent = '中止辨識';
        }
      } else {
        showCustomAlert('分析完成', '所有新增的相片 AI 標記完成！⭐', 'success');
      }

      elAiProgressContainer.classList.remove('show');
      elBtnAiAnalyze.disabled = false;
      if (elBtnAiAnalyzeAll) elBtnAiAnalyzeAll.disabled = false;
      elBtnScan.disabled = false;
      elBtnBackupStart.disabled = false;
      
      // Reload current semester data to update statuses
      switchSemester(currentSemesterIndex, selectedFolderId, activeFilter);
    }
    return;
  }

  const item = aiQueue.shift();
  aiActiveCount++;
  elAiCurrentFile.textContent = `辨識中: ${item.folderName || ''}/${item.name}`;

  try {
    const res = await fetch('/api/analyze-photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        semesterName: item.semesterName,
        folderId: item.folderId,
        fileId: item.fileId
      })
    });
    const data = await res.json();
    
    if (data.success && data.result) {
      // Write the analysis result into the local file state directly
      const folder = currentSemesterData.folders.find(f => f.id === item.folderId);
      if (folder) {
        const img = folder.images.find(i => i.id === item.fileId);
        if (img) {
          img.analyzed = true;
          img.isJim = data.result.download;
          img.targetSize = data.result.targetSize;
          img.faces = data.result.faces;
          
          let maxSim = 0.0;
          if (data.result.faces && data.result.faces.length > 0) {
            maxSim = Math.max(...data.result.faces.map(f => f.similarity));
          }
          img.similarity = maxSim;
        }
      }
    }
  } catch (err) {
    console.error(`AI analysis failed for ${item.name}:`, err.message);
  } finally {
    aiActiveCount--;
    const completedCount = aiTotalCount - aiQueue.length - aiActiveCount;
    updateAIProgressUI(completedCount);
    
    // Live refresh the photos grid as items complete
    renderPhotosGrid();
    
    // Trigger next item in queue
    processNextAIQueueItem();
  }
}

function startAIAnalysisAllQueue() {
  if (isAnalyzing) return;

  if (!currentSemesterData || !currentSemesterData.folders || currentSemesterData.folders.length === 0) {
    showCustomAlert('提示', '請先在左側點選「掃描雲端相簿」以讀取本學期照片。', 'info');
    return;
  }

  // Gather only UNANALYZED images (analyzed === false) in ALL folders of this semester
  aiQueue = [];
  currentSemesterData.folders.forEach(folder => {
    folder.images.forEach(img => {
      if (!img.analyzed) {
        aiQueue.push({
          semesterName: config.semesters[currentSemesterIndex].name,
          folderId: folder.id,
          folderName: folder.name,
          fileId: img.id,
          name: img.name
        });
      }
    });
  });

  if (aiQueue.length === 0) {
    showCustomAlert('提示', '本學期所有活動資料夾內的所有相片均已辨識完成。✨', 'info');
    return;
  }

  aiTotalCount = aiQueue.length;
  aiActiveCount = 0;
  isAnalyzing = true;

  // Show UI Progress container (Modal)
  elAiProgressContainer.classList.add('show');
  if (elBtnCancelAi) {
    elBtnCancelAi.disabled = false;
    elBtnCancelAi.textContent = '中止辨識';
  }
  updateAIProgressUI();

  // Disable buttons while running
  elBtnAiAnalyze.disabled = true;
  if (elBtnAiAnalyzeAll) elBtnAiAnalyzeAll.disabled = true;
  elBtnScan.disabled = true;

  // Start concurrent consumers
  for (let i = 0; i < Math.min(MAX_CONCURRENT_AI, aiQueue.length); i++) {
    processNextAIQueueItem();
  }
}

function updateAIProgressUI(completed = 0) {
  const percent = Math.round(completed / aiTotalCount * 100);
  elAiProgressText.textContent = `${completed} / ${aiTotalCount} (${percent}%)`;
  elAiProgressFill.style.width = `${percent}%`;
}

// -----------------------------------------------------------------------------
// Backup Process Logic
// -----------------------------------------------------------------------------
async function startBackupProcess(forceAllFolders = false) {
  if (!config || !config.googleApiKey || !config.backupPath) {
    showCustomAlert('設定未完成', '請設定 Google API Key 與本地備份目標路徑！', 'error');
    elBtnSettings.click();
    return;
  }

  // 1. Collect all checked files for download
  const filesToDownload = [];
  
  if (!currentSemesterData || !currentSemesterData.folders) return;

  const foldersToScan = (selectedFolderId === 'all' || forceAllFolders)
    ? currentSemesterData.folders
    : currentSemesterData.folders.filter(f => f.id === selectedFolderId || `folder_local_${f.name}` === selectedFolderId);

  foldersToScan.forEach(folder => {
    // Add images
    folder.images.forEach(img => {
      const isChecked = getDownloadState({ ...img, type: 'image' });
      if (isChecked) {
        filesToDownload.push({
          fileId: img.id,
          fileName: img.name,
          folderName: folder.name,
          isVideo: false,
          keepOriginal: getKeepOriginalState({ ...img, type: 'image' })
        });
      }
    });
    
    // Add videos
    folder.videos.forEach(vid => {
      const isChecked = getDownloadState({ ...vid, type: 'video' });
      if (isChecked) {
        filesToDownload.push({
          fileId: vid.id,
          fileName: vid.name,
          folderName: folder.name,
          isVideo: true,
          keepOriginal: true // Videos are always original size
        });
      }
    });
  });

  if (filesToDownload.length === 0) {
    showCustomAlert('提示', '目前沒有勾選任何欲下載備份的照片或影片。', 'info');
    return;
  }

  const confirmMsg = `即將開始備份 ${filesToDownload.length} 個檔案到您電腦的路徑：\n${config.backupPath}\n\n確定開始嗎？`;
  const confirmed = await showCustomConfirm('確認備份', confirmMsg);
  if (!confirmed) return;

  // 2. Open Backup Modal Overlay
  elBackupModal.classList.add('show');
  elBackupDoneActions.classList.add('hidden');
  if (elBackupRunningActions) {
    elBackupRunningActions.classList.remove('hidden');
  }
  if (elBtnCancelBackup) {
    elBtnCancelBackup.disabled = false;
    elBtnCancelBackup.textContent = '中止備份';
  }
  elBackupProgressFill.style.width = '0%';
  elBackupProgressPercent.textContent = '0%';
  elBackupProgressCount.textContent = `0 / ${filesToDownload.length}`;
  elBackupCurrentFile.textContent = '正在啟動背景下載排程...';
  elBackupLogBox.innerHTML = '';

  // 3. Post to start backup
  try {
    const res = await fetch('/api/backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        semesterId: config.semesters[currentSemesterIndex].id,
        filesToDownload
      })
    });
    const data = await res.json();
    
    if (data.error) {
      appendLog(`啟動備份錯誤: ${data.error}`);
      elBackupCurrentFile.textContent = '下載啟動失敗。';
      if (elBackupRunningActions) elBackupRunningActions.classList.add('hidden');
      elBackupDoneActions.classList.remove('hidden');
    } else {
      // Start polling backup progress
      pollBackupStatus(data.taskId);
    }
  } catch (err) {
    appendLog(`連線至後端服務失敗: ${err.message}`);
    elBackupCurrentFile.textContent = '連線伺服器失敗。';
    if (elBackupRunningActions) elBackupRunningActions.classList.add('hidden');
    elBackupDoneActions.classList.remove('hidden');
  }
}

function pollBackupStatus(taskId) {
  currentBackupTaskId = taskId;
  if (backupPollInterval) clearInterval(backupPollInterval);

  backupPollInterval = setInterval(async () => {
    try {
      const res = await fetch(`/api/backup/status/${taskId}`);
      const data = await res.json();

      // Update UI Progress
      elBackupProgressFill.style.width = `${data.progress}%`;
      elBackupProgressPercent.textContent = `${data.progress}%`;
      elBackupProgressCount.textContent = `${data.downloadedCount + data.failedCount} / ${data.totalFiles}`;
      elBackupCurrentFile.textContent = data.currentFile ? `正在下載: ${data.currentFile}` : '處理中...';

      // Update Logs
      elBackupLogBox.innerHTML = '';
      data.logs.forEach(log => {
        appendLog(log);
      });
      
      // Auto scroll logs
      elBackupLogBox.scrollTop = elBackupLogBox.scrollHeight;

      if (data.status === 'completed') {
        clearInterval(backupPollInterval);
        backupPollInterval = null;
        currentBackupTaskId = null;
        elBackupCurrentFile.textContent = '備份完成！🎈✨';
        if (elBackupRunningActions) elBackupRunningActions.classList.add('hidden');
        elBackupDoneActions.classList.remove('hidden');
      } else if (data.status === 'cancelled') {
        clearInterval(backupPollInterval);
        backupPollInterval = null;
        currentBackupTaskId = null;
        elBackupCurrentFile.textContent = '備份已手動中止。';
        if (elBackupRunningActions) elBackupRunningActions.classList.add('hidden');
        elBackupDoneActions.classList.remove('hidden');
      } else if (data.status === 'failed') {
        clearInterval(backupPollInterval);
        backupPollInterval = null;
        currentBackupTaskId = null;
        elBackupCurrentFile.textContent = '備份因多次下載失敗已自動中止，請等候片刻再試。';
        if (elBackupRunningActions) elBackupRunningActions.classList.add('hidden');
        elBackupDoneActions.classList.remove('hidden');
      }
    } catch (err) {
      appendLog(`更新進度時連線失敗: ${err.message}`);
    }
  }, 1000);
}

function appendLog(message) {
  const p = document.createElement('p');
  p.textContent = message;
  elBackupLogBox.appendChild(p);
}
