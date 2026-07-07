const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const axios = require('axios');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/single', express.static(path.join(__dirname, '../single')));
app.use('/test-set', express.static(path.join(__dirname, '../test-set')));
app.use('/references', express.static(path.join(__dirname, 'references')));

app.use('/local-media', (req, res, next) => {
  const config = loadConfig();
  if (config.backupPath && fs.existsSync(config.backupPath)) {
    express.static(config.backupPath)(req, res, next);
  } else {
    res.status(404).send('Backup path not configured or directory does not exist');
  }
});

// Promise-chain lock to serialize writes to the semester JSON databases and prevent race conditions
const semesterWriteChains = {};
function runSerialized(semesterName, task) {
  if (!semesterWriteChains[semesterName]) {
    semesterWriteChains[semesterName] = Promise.resolve();
  }
  const nextPromise = semesterWriteChains[semesterName].then(() => task());
  semesterWriteChains[semesterName] = nextPromise.catch(() => { }); // Catch errors so the chain doesn't break
  return nextPromise;
}

// Standalone Test APIs for Local Face Recognition
app.get('/api/test-rec/list', (req, res) => {
  try {
    const singleDir = path.join(__dirname, '../single');
    const testSetDir = path.join(__dirname, '../test-set');

    const singleFiles = fs.existsSync(singleDir)
      ? fs.readdirSync(singleDir).filter(f => f.toLowerCase().match(/\.(jpg|jpeg|png|webp)$/))
      : [];

    const testSetFiles = fs.existsSync(testSetDir)
      ? fs.readdirSync(testSetDir).filter(f => f.toLowerCase().match(/\.(jpg|jpeg|png|webp)$/))
      : [];

    res.json({ success: true, single: singleFiles, testSet: testSetFiles });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/test-rec/run', (req, res) => {
  const { filename } = req.body;
  if (!filename) {
    return res.status(400).json({ error: 'Missing filename' });
  }

  const singleDir = path.join(__dirname, '../single');
  const testSetDir = path.join(__dirname, '../test-set');
  const targetPath = path.join(testSetDir, filename);

  if (!fs.existsSync(targetPath)) {
    return res.status(404).json({ error: `File not found: ${filename}` });
  }

  const { execFile } = require('child_process');
  const scriptPath = path.join(__dirname, 'recognize.py');

  const startTime = Date.now();

  execFile('python3', [scriptPath, singleDir, targetPath], (error, stdout, stderr) => {
    const elapsed = Date.now() - startTime;

    if (error) {
      console.error('Python execution error:', stderr || error.message);
      return res.status(500).json({ error: `本機 AI 辨識出錯: ${stderr || error.message}` });
    }

    try {
      // Safely extract the JSON line from python output (ignores initial warnings or progress prints)
      const lines = stdout.trim().split('\n');
      const jsonLine = lines.find(line => line.trim().startsWith('{') && line.trim().endsWith('}'));
      if (!jsonLine) {
        throw new Error('無法從 Python 輸出中找到 JSON 比對結果');
      }
      const result = JSON.parse(jsonLine.trim());
      result.elapsedMs = elapsed;
      res.json({ success: true, result });
    } catch (parseErr) {
      console.error('Failed to parse python output:', stdout, parseErr.message);
      res.status(500).json({ error: `解析 AI 辨識結果失敗: ${parseErr.message}`, raw: stdout });
    }
  });
});

// Cloud Test Endpoints for Standalone Face Recognition
app.get('/api/test-cloud/list', async (req, res) => {
  const config = loadConfig();
  const { googleApiKey, testFolderId } = config;

  if (!googleApiKey) {
    return res.status(400).json({ error: '請先在設定中設定 Google API Key' });
  }

  // Use dynamic Folder ID from config.json, default to the user's initial test folder ID
  const folderId = testFolderId || '1tKGyOG39jVLjEmTCAyrGlbcVJlm5SWlI';

  try {
    console.log(`Scanning test cloud folder: ${folderId}`);

    // We list all files in this folder from Google Drive
    const driveUrl = `https://www.googleapis.com/drive/v3/files`;
    const driveResponse = await axios.get(driveUrl, {
      params: {
        q: `'${folderId}' in parents and trashed = false`,
        fields: 'files(id, name, mimeType, thumbnailLink)',
        pageSize: 100,
        key: googleApiKey,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true
      }
    });

    // Filter image files in Javascript (avoids startsWith query syntax errors on Google Drive)
    const files = (driveResponse.data.files || []).filter(f => f.mimeType && f.mimeType.startsWith('image/'));
    // Sort files by name so they display in order
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

    const singleDir = path.join(__dirname, '../single');
    const singleFiles = fs.existsSync(singleDir)
      ? fs.readdirSync(singleDir).filter(f => f.toLowerCase().match(/\.(jpg|jpeg|png|webp)$/))
      : [];

    res.json({ success: true, folderId, single: singleFiles, testSet: files });
  } catch (error) {
    console.error('Error scanning test cloud folder:', error.message);
    res.status(500).json({ error: `掃描雲端測試目錄失敗: ${error.response ? JSON.stringify(error.response.data) : error.message}` });
  }
});

app.post('/api/test-cloud/run', async (req, res) => {
  const { fileId, thumbnailLink } = req.body;
  if (!fileId || !thumbnailLink) {
    return res.status(400).json({ error: 'Missing fileId or thumbnailLink' });
  }

  const singleDir = path.join(__dirname, '../single');
  const tempFilePath = path.join(__dirname, `temp_cloud_${fileId}.jpg`);

  try {
    // Convert the thumbnailLink to high resolution (=s1000)
    const highResUrl = thumbnailLink.replace(/=s\d+/, '=s1000');
    console.log(`Downloading cloud thumbnail for analysis: ${highResUrl}`);

    // Download the high-res thumbnail.
    // It's on googleusercontent.com CDN, so it doesn't need API Key or auth header, bypassing 403 blocks!
    const imageResponse = await axios.get(highResUrl, {
      responseType: 'arraybuffer',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      },
      timeout: 20000 // 20 sec timeout
    });

    // Write image buffer to temp file
    fs.writeFileSync(tempFilePath, imageResponse.data);

    // Call Python face recognition script
    const { execFile } = require('child_process');
    const scriptPath = path.join(__dirname, 'recognize.py');

    const startTime = Date.now();

    execFile('python3', [scriptPath, singleDir, tempFilePath], (error, stdout, stderr) => {
      const elapsed = Date.now() - startTime;

      // Clean up temp file immediately
      if (fs.existsSync(tempFilePath)) {
        try {
          fs.unlinkSync(tempFilePath);
        } catch (unlinkErr) {
          console.error('Error deleting temp file:', unlinkErr.message);
        }
      }

      if (error) {
        console.error('Python execution error:', stderr || error.message);
        return res.status(500).json({ error: `本機 AI 辨識出錯: ${stderr || error.message}` });
      }

      try {
        console.log('Python output:', stdout.trim());
        // Safely extract the JSON line from python output (ignores initial warnings or progress prints)
        const lines = stdout.trim().split('\n');
        const jsonLine = lines.find(line => line.trim().startsWith('{') && line.trim().endsWith('}'));
        if (!jsonLine) {
          throw new Error('無法從 Python 輸出中找到 JSON 比對結果');
        }
        const result = JSON.parse(jsonLine.trim());
        result.elapsedMs = elapsed;
        res.json({ success: true, result });
      } catch (parseErr) {
        console.error('Failed to parse python output:', stdout, parseErr.message);
        res.status(500).json({ error: `解析 AI 辨識結果失敗: ${parseErr.message}`, raw: stdout });
      }
    });

  } catch (error) {
    // Clean up temp file on download failure
    if (fs.existsSync(tempFilePath)) {
      try {
        fs.unlinkSync(tempFilePath);
      } catch (unlinkErr) { }
    }
    console.error('Error downloading thumbnail for cloud test:', error.message);
    res.status(500).json({ error: `下載雲端相片縮圖失敗: ${error.message}` });
  }
});

const GLOBAL_CONFIG_PATH = path.join(__dirname, 'config_global.json');
const SEMESTERS_DIR = path.join(__dirname, 'semesters');
const REFERENCES_DIR = path.join(__dirname, 'references');

// Ensure directories exist
if (!fs.existsSync(REFERENCES_DIR)) {
  fs.mkdirSync(REFERENCES_DIR, { recursive: true });
}
if (!fs.existsSync(SEMESTERS_DIR)) {
  fs.mkdirSync(SEMESTERS_DIR, { recursive: true });
}

// Automatic database migration from config.json to config_global.json + semesters/*.json
const LEGACY_CONFIG_PATH = path.join(__dirname, 'config.json');
if (fs.existsSync(LEGACY_CONFIG_PATH)) {
  try {
    console.log('Migrating legacy config.json database to the new split architecture...');
    const raw = fs.readFileSync(LEGACY_CONFIG_PATH, 'utf-8');
    const parsed = JSON.parse(raw);

    const semestersList = [];
    if (parsed.semesters && Array.isArray(parsed.semesters)) {
      for (const sem of parsed.semesters) {
        // 1. Save individual semester database
        const semFilename = path.join(SEMESTERS_DIR, `${sem.name}.json`);
        const semData = {
          summary: sem.summary || '',
          folders: sem.folders || []
        };
        // Migrate legacy formats and add fields if not present
        if (semData.folders && Array.isArray(semData.folders)) {
          semData.folders.forEach(f => {
            if (f.images && Array.isArray(f.images)) {
              f.images = f.images.map(img => ({
                id: img.id,
                name: img.name,
                mimeType: img.mimeType,
                size: img.size,
                thumbnailLink: img.thumbnailLink,
                analyzed: img.analyzed || (img.aiResult !== undefined),
                isJim: img.isJim || (img.aiResult && img.aiResult.download) || false,
                similarity: img.similarity || (img.aiResult && img.aiResult.reason && parseFloat(img.aiResult.reason.match(/相似度:\s*([0-9.]+)/)?.[1] || 0)) || 0.0,
                downloaded: img.downloaded || false,
                targetSize: img.targetSize || (img.aiResult && img.aiResult.targetSize) || null,
                faces: img.faces || (img.aiResult && img.aiResult.faces) || []
              }));
            }
            if (f.videos && Array.isArray(f.videos)) {
              f.videos = f.videos.map(vid => ({
                id: vid.id,
                name: vid.name,
                mimeType: vid.mimeType,
                size: vid.size,
                thumbnailLink: vid.thumbnailLink,
                analyzed: vid.analyzed || false,
                isJim: vid.isJim || false,
                similarity: vid.similarity || 0.0,
                downloaded: vid.downloaded || false
              }));
            }
          });
        }
        fs.writeFileSync(semFilename, JSON.stringify(semData, null, 2), 'utf-8');
        console.log(`Saved semester data for: ${sem.name} to semesters/${sem.name}.json`);

        // 2. Keep only metadata in semesters list
        semestersList.push({
          id: sem.id,
          name: sem.name
        });
      }
    }

    // 3. Write new config_global.json
    const globalConfig = {
      geminiApiKey: parsed.geminiApiKey || '',
      googleApiKey: parsed.googleApiKey || '',
      backupPath: parsed.backupPath || '',
      jimReferenceFolderId: parsed.jimReferenceFolderId || '',
      testFolderId: parsed.testFolderId || '',
      semesters: semestersList.length > 0 ? semestersList : undefined
    };

    fs.writeFileSync(GLOBAL_CONFIG_PATH, JSON.stringify(globalConfig, null, 2), 'utf-8');
    console.log('Saved config_global.json successfully.');

    // 4. Back up legacy config.json
    fs.renameSync(LEGACY_CONFIG_PATH, `${LEGACY_CONFIG_PATH}.bak`);
    console.log('Migration complete. Legacy config.json renamed to config.json.bak.');
  } catch (err) {
    console.error('Migration failed:', err.message);
  }
}

// Default configuration
const DEFAULT_GLOBAL_CONFIG = {
  geminiApiKey: '',
  googleApiKey: '',
  backupPath: '/Users/macintosh/Library/CloudStorage/GoogleDrive-joannahep@gmail.com/My Drive/C03_Photo/JIM/',
  jimReferenceFolderId: '',
  testFolderId: '',
  semesters: [
    { id: '18IDXVvnbndqlndqAnghopuiqhdmzLL2W', name: '一綠上學期', filename: 'grade1_sem1' },
    { id: '1EH8xUf8klnedEungC8g1C5zFzmn542oj', name: '一綠下學期', filename: 'grade1_sem2' },
    { id: '1C4-pBClVnlojeP96QXkPT42FnZro59qE', name: '二綠上學期', filename: 'grade2_sem1' },
    { id: '1hFuJa4OWqNdGia1jXBe-INHJPH-AnQKM', name: '二綠下學期', filename: 'grade2_sem2' }
  ]
};

// Global task runner status for backups
const backupTasks = {};

// Load config helper (reads config_global.json)
function loadConfig() {
  if (!fs.existsSync(GLOBAL_CONFIG_PATH)) {
    fs.writeFileSync(GLOBAL_CONFIG_PATH, JSON.stringify(DEFAULT_GLOBAL_CONFIG, null, 2), 'utf-8');
    return DEFAULT_GLOBAL_CONFIG;
  }
  try {
    const raw = fs.readFileSync(GLOBAL_CONFIG_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!parsed.semesters || parsed.semesters.length === 0) {
      parsed.semesters = DEFAULT_GLOBAL_CONFIG.semesters;
    }
    return parsed;
  } catch (err) {
    console.error('Error parsing config_global.json, returning default config', err);
    return DEFAULT_GLOBAL_CONFIG;
  }
}

// Save config helper (writes config_global.json)
function saveConfig(config) {
  fs.writeFileSync(GLOBAL_CONFIG_PATH, JSON.stringify(config, null, 2), 'utf-8');
}

// Load individual semester database
function loadSemesterData(semesterNameOrId) {
  const config = loadConfig();
  const semester = config.semesters.find(s =>
    s.name === semesterNameOrId ||
    s.filename === semesterNameOrId ||
    s.id === semesterNameOrId
  );
  const nameToUse = semester ? (semester.filename || semester.name) : semesterNameOrId;
  const filePath = path.join(SEMESTERS_DIR, `${nameToUse}.json`);
  if (!fs.existsSync(filePath)) {
    return { summary: '', folders: [] };
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error(`Error parsing semester data for ${nameToUse}:`, err.message);
    return { summary: '', folders: [] };
  }
}

// Save individual semester database
function saveSemesterData(semesterNameOrId, data) {
  const config = loadConfig();
  const semester = config.semesters.find(s =>
    s.name === semesterNameOrId ||
    s.filename === semesterNameOrId ||
    s.id === semesterNameOrId
  );
  const nameToUse = semester ? (semester.filename || semester.name) : semesterNameOrId;
  const filePath = path.join(SEMESTERS_DIR, `${nameToUse}.json`);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

// Helper to list files from Google Drive
async function listFilesInFolder(folderId, apiKey) {
  let files = [];
  let pageToken = null;
  do {
    const response = await axios.get('https://www.googleapis.com/drive/v3/files', {
      params: {
        q: `'${folderId}' in parents and trashed = false`,
        fields: 'nextPageToken, files(id, name, mimeType, size, thumbnailLink, createdTime, imageMediaMetadata/time)',
        key: apiKey,
        pageSize: 1000,
        pageToken: pageToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true
      }
    });
    files = files.concat(response.data.files || []);
    pageToken = response.data.nextPageToken;
  } while (pageToken);
  return files;
}

// Helper to convert local file to a GoogleGenerativeAI.Part object
function fileToGenerativePart(filePath, mimeType) {
  return {
    inlineData: {
      data: Buffer.from(fs.readFileSync(filePath)).toString("base64"),
      mimeType
    }
  };
}

// Get global config settings
app.get('/api/config', (req, res) => {
  res.json(loadConfig());
});

// Update global config settings
app.post('/api/config', (req, res) => {
  const currentConfig = loadConfig();
  // Merge req.body safely into currentConfig
  const updatedConfig = { ...currentConfig, ...req.body };
  saveConfig(updatedConfig);
  res.json({ success: true, config: updatedConfig });
});

// Reference photos synchronizer
app.post('/api/sync-references', async (req, res) => {
  const config = loadConfig();
  const sourceDir = config.jimReferenceFolderId;

  if (!sourceDir) {
    return res.status(400).json({ error: '請先在設定中設定 Jim 參考相片路徑' });
  }

  if (!fs.existsSync(sourceDir)) {
    return res.status(404).json({ error: `找不到設定的來源路徑: ${sourceDir}` });
  }

  try {
    const files = fs.readdirSync(sourceDir);
    const copiedFiles = [];

    // Clean old references first
    const oldFiles = fs.readdirSync(REFERENCES_DIR);
    for (const oldFile of oldFiles) {
      fs.unlinkSync(path.join(REFERENCES_DIR, oldFile));
    }

    // Copy new reference files (images only)
    for (const file of files) {
      if (file.toLowerCase().match(/\.(jpg|jpeg|png|webp)$/)) {
        const srcPath = path.join(sourceDir, file);
        const destPath = path.join(REFERENCES_DIR, file);
        fs.copyFileSync(srcPath, destPath);
        copiedFiles.push(file);
      }
    }

    res.json({ success: true, count: copiedFiles.length, files: copiedFiles });
  } catch (err) {
    console.error('Error syncing references:', err.message);
    res.status(500).json({ error: `同步失敗: ${err.message}` });
  }
});

// Get reference photos list
app.get('/api/references', (req, res) => {
  try {
    const files = fs.readdirSync(REFERENCES_DIR)
      .filter(f => f.toLowerCase().match(/\.(jpg|jpeg|png|webp)$/))
      .map(f => `/references/${f}`);
    res.json({ files });
  } catch (err) {
    res.json({ files: [] });
  }
});

// Post scan of a semester (fetch Google Drive and perform incremental merge)
app.post('/api/scan-semester', async (req, res) => {
  const { semesterId } = req.body;
  const config = loadConfig();
  const { googleApiKey, geminiApiKey } = config;

  if (!googleApiKey) {
    return res.status(400).json({ error: '請填入 Google API Key' });
  }

  const semester = config.semesters.find(s => s.id === semesterId);
  if (!semester) {
    return res.status(404).json({ error: '找不到該學期設定' });
  }

  try {
    console.log(`Scanning semester folder: ${semester.name} (${semesterId})`);

    // Reset offline flag if we start scanning successfully
    const currentConfig = loadConfig();
    const semInConfig = currentConfig.semesters.find(s => s.id === semesterId);
    if (semInConfig && semInConfig.isOffline) {
      delete semInConfig.isOffline;
      saveConfig(currentConfig);
    }

    // Step 1: List all children of the semester folder to find activity subfolders
    const rootItems = await listFilesInFolder(semesterId, googleApiKey);
    const subfolders = rootItems.filter(item => item.mimeType === 'application/vnd.google-apps.folder');

    // Sort subfolders alphabetically (usually starts with dates like 20260401)
    subfolders.sort((a, b) => a.name.localeCompare(b.name));

    // Load existing semester data for incremental merging
    const existingData = loadSemesterData(semester.name);
    const foldersData = [];

    // Helper to merge media lists (retains analyzed/downloaded states for existing files)
    const mergeMediaLists = (scannedList, existingList) => {
      return scannedList.map(scannedItem => {
        const existingItem = (existingList || []).find(item => item.id === scannedItem.id);
        if (existingItem) {
          return {
            id: scannedItem.id,
            name: scannedItem.name,
            mimeType: scannedItem.mimeType,
            size: scannedItem.size,
            thumbnailLink: scannedItem.thumbnailLink,
            createdTime: scannedItem.createdTime || existingItem.createdTime || null,
            imageMediaMetadata: scannedItem.imageMediaMetadata || existingItem.imageMediaMetadata || null,
            analyzed: existingItem.analyzed || false,
            isJim: existingItem.isJim || false,
            similarity: existingItem.similarity !== undefined ? existingItem.similarity : 0.0,
            downloaded: existingItem.downloaded || false,
            targetSize: existingItem.targetSize || null,
            faces: existingItem.faces || []
          };
        } else {
          return {
            id: scannedItem.id,
            name: scannedItem.name,
            mimeType: scannedItem.mimeType,
            size: scannedItem.size,
            thumbnailLink: scannedItem.thumbnailLink,
            createdTime: scannedItem.createdTime || null,
            imageMediaMetadata: scannedItem.imageMediaMetadata || null,
            analyzed: false,
            isJim: false,
            similarity: 0.0,
            downloaded: false,
            targetSize: null,
            faces: []
          };
        }
      });
    };

    // Step 2: Scan files inside each subfolder
    for (const folder of subfolders) {
      console.log(`Scanning subfolder: ${folder.name}`);
      const folderFiles = await listFilesInFolder(folder.id, googleApiKey);

      const scannedImages = [];
      const scannedVideos = [];

      for (const file of folderFiles) {
        if (file.mimeType.startsWith('image/')) {
          scannedImages.push({
            id: file.id,
            name: file.name,
            mimeType: file.mimeType,
            size: file.size,
            thumbnailLink: file.thumbnailLink,
            createdTime: file.createdTime,
            imageMediaMetadata: file.imageMediaMetadata
          });
        } else if (file.mimeType.startsWith('video/')) {
          scannedVideos.push({
            id: file.id,
            name: file.name,
            mimeType: file.mimeType,
            size: file.size,
            thumbnailLink: file.thumbnailLink,
            createdTime: file.createdTime,
            videoMediaMetadata: file.videoMediaMetadata
          });
        }
      }

      // Merge with existing cached folder data if present
      const existingFolder = (existingData.folders || []).find(f => f.id === folder.id);
      const images = mergeMediaLists(scannedImages, existingFolder ? existingFolder.images : []);
      const videos = mergeMediaLists(scannedVideos, existingFolder ? existingFolder.videos : []);

      foldersData.push({
        id: folder.id,
        name: folder.name,
        images,
        videos
      });
    }

    // Step 3: Use Gemini to generate a sweet activities summary based on folder names
    let summary = existingData.summary || '';

    // Only generate new summary if there wasn't one, or if folders changed significantly
    const foldersChanged = !existingData.folders || existingData.folders.length !== foldersData.length;
    if (geminiApiKey && foldersData.length > 0 && (!summary || foldersChanged)) {
      try {
        console.log('Generating semester summary using Gemini...');
        const genAI = new GoogleGenerativeAI(geminiApiKey);
        const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

        const folderNames = foldersData.map(f => f.name).join('\n');
        const prompt = `你是一位幼兒園與小學的溫馨班級導師。以下是孩子在學校「${semester.name}」所參與的校園活動資料夾名稱列表：
\n${folderNames}\n
請為 these 活動整理出一份可愛、童趣且充滿溫馨氛圍的學期活動回顧總結（繁體中文，約 150-250 字）。請以親切溫柔的口氣向家長報告，讓家長能感受到孩子豐富精彩的校園生活。`;

        const result = await model.generateContent(prompt);
        summary = result.response.text();
      } catch (geminiError) {
        console.error('Error generating summary with Gemini:', geminiError.message);
        summary = `本學期共進行了 ${foldersData.length} 個精彩活動，包含：` + foldersData.map(f => f.name.replace(/^\d+/, '')).join('、') + '。';
      }
    } else if (!summary) {
      summary = `本學期共進行了 ${foldersData.length} 個精彩活動。請設定 Gemini API Key 以自動生成精美的學期活動溫馨總結。`;
    }

    // Save output into the individual semester file with serialized merging to preserve concurrent updates
    let finalFolders = foldersData;
    await runSerialized(semester.name, async () => {
      const freshData = loadSemesterData(semester.name);
      finalFolders = foldersData.map(fData => {
        const freshFolder = (freshData.folders || []).find(ff => ff.id === fData.id);
        const images = mergeMediaLists(fData.images, freshFolder ? freshFolder.images : []);
        const videos = mergeMediaLists(fData.videos, freshFolder ? freshFolder.videos : []);
        return {
          ...fData,
          images,
          videos
        };
      });
      saveSemesterData(semester.name, { folders: finalFolders, summary });
    });

    res.json({ success: true, folders: finalFolders, summary });
  } catch (error) {
    console.error('Error scanning semester:', error.message);
    
    const isGoogleMissing = error.response && (error.response.status === 404 || error.response.status === 403);
    if (isGoogleMissing) {
      console.warn(`Semester folder ${semesterId} not found or forbidden on Google Drive. Flagging as isOffline.`);
      const currentConfig = loadConfig();
      const semInConfig = currentConfig.semesters.find(s => s.id === semesterId);
      if (semInConfig) {
        semInConfig.isOffline = true;
        saveConfig(currentConfig);
      }
      return res.status(403).json({
        error: `掃描失敗：此學期之雲端相簿已被移除或無讀取權限，系統已自動將此學期轉為「唯讀封存模式」保護。`,
        isOffline: true
      });
    }
    res.status(500).json({ error: `掃描學期失敗: ${error.message}` });
  }
});

// Load semester data
app.get('/api/semester-data/:semesterId', (req, res) => {
  const { semesterId } = req.params;
  const config = loadConfig();
  const semester = config.semesters.find(s => s.id === semesterId);
  if (semester) {
    const semData = loadSemesterData(semester.name);
    return res.json({ 
      folders: semData.folders || [], 
      summary: semData.summary || '',
      isOffline: semester.isOffline || false
    });
  }
  res.json({ folders: [], summary: '', isOffline: false });
});

// Load local semester data from backup path
app.get('/api/local-semester-data/:semesterId', (req, res) => {
  const { semesterId } = req.params;
  const config = loadConfig();
  const semester = config.semesters.find(s => s.id === semesterId);
  if (!semester) {
    return res.json({ folders: [], summary: '找不到該學期資料。' });
  }

  if (!config.backupPath) {
    return res.json({ folders: [], summary: '尚未設定本地備份路徑。請在「設定助手」中設定。' });
  }

  let semDirPath = path.join(config.backupPath, semester.name);
  if (!fs.existsSync(semDirPath)) {
    // Try robust folder matching (e.g. matching "二下學期" for "二綠下學期")
    const prefix = semester.name.substring(0, 1); // e.g., "二"
    const suffix = semester.name.includes('上學期') ? '上學期' : (semester.name.includes('下學期') ? '下學期' : '');
    
    let matched = false;
    if (suffix) {
      try {
        if (fs.existsSync(config.backupPath)) {
          const diskFolders = fs.readdirSync(config.backupPath, { withFileTypes: true })
            .filter(ent => ent.isDirectory())
            .map(ent => ent.name);
          const matchedFolder = diskFolders.find(f => f.startsWith(prefix) && f.endsWith(suffix));
          if (matchedFolder) {
            semDirPath = path.join(config.backupPath, matchedFolder);
            matched = true;
          }
        }
      } catch (err) {
        console.error('Error auto-resolving local semester directory:', err.message);
      }
    }
    
    if (!matched) {
      return res.json({ folders: [], summary: `本地備份路徑下無此學期資料夾：${semester.name}` });
    }
  }

  try {
    const dbData = loadSemesterData(semester.name) || { folders: [], summary: '' };
    const localFolders = [];
    const entries = fs.readdirSync(semDirPath, { withFileTypes: true });

    let totalImages = 0;
    let totalVideos = 0;

    for (const entry of entries) {
      if (entry.isDirectory()) {
        const folderName = entry.name;
        const folderPath = path.join(semDirPath, folderName);
        const files = fs.readdirSync(folderPath);

        const dbFolder = dbData.folders ? dbData.folders.find(f => f.name === folderName) : null;
        const images = [];
        const videos = [];

        for (const file of files) {
          const ext = path.extname(file).toLowerCase();
          const isImage = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext);
          const isVideo = ['.mp4', '.mov', '.avi', '.mkv', '.3gp'].includes(ext);

          if (!isImage && !isVideo) continue;

          // Get local file size
          let sizeBytes = 0;
          let createdTimeLocal = null;
          try {
            const stats = fs.statSync(path.join(folderPath, file));
            sizeBytes = stats.size;
            createdTimeLocal = stats.birthtime.toISOString();
          } catch (e) {
            console.error(`Error reading stats for ${file}:`, e.message);
          }

          // Look up in database
          let dbItem = null;
          if (dbFolder) {
            const dbList = isVideo ? (dbFolder.videos || []) : (dbFolder.images || []);
            dbItem = dbList.find(item => item.name === file);
          }

          const localUrl = `/local-media/${encodeURIComponent(semester.name)}/${encodeURIComponent(folderName)}/${encodeURIComponent(file)}`;

          if (dbItem) {
            const itemCopy = {
              ...dbItem,
              thumbnailLink: localUrl,
              size: dbItem.size || sizeBytes.toString(),
              localSize: sizeBytes.toString(),
              downloaded: true,
              createdTime: dbItem.createdTime || createdTimeLocal
            };
            if (isVideo) {
              videos.push(itemCopy);
              totalVideos++;
            } else {
              images.push(itemCopy);
              totalImages++;
            }
          } else {
            // New local item not in DB
            const newItem = {
              id: `local_${folderName}_${file}`,
              name: file,
              type: isVideo ? 'video' : 'image',
              thumbnailLink: localUrl,
              size: sizeBytes.toString(),
              localSize: sizeBytes.toString(),
              downloaded: true,
              createdTime: createdTimeLocal,
              analyzed: false
            };
            if (isVideo) {
              videos.push(newItem);
              totalVideos++;
            } else {
              images.push(newItem);
              totalImages++;
            }
          }
        }

        if (images.length > 0 || videos.length > 0) {
          localFolders.push({
            id: `folder_local_${folderName}`,
            name: folderName,
            images,
            videos
          });
        }
      }
    }

    res.json({
      folders: localFolders,
      summary: `讀取本地備份成功！共偵測到 ${localFolders.length} 個活動資料夾，包含 ${totalImages} 張照片、${totalVideos} 個影片。`
    });
  } catch (err) {
    console.error('Error scanning local semester:', err.message);
    res.status(500).json({ error: `掃描本地學期失敗: ${err.message}` });
  }
});

// Trigger comparison of cloud vs local backup files
app.post('/api/backup/compare', (req, res) => {
  const { semesterId } = req.body;
  if (!semesterId) {
    return res.status(400).json({ error: 'Missing semesterId' });
  }

  const config = loadConfig();
  const semester = config.semesters.find(s => s.id === semesterId);
  if (!semester) {
    return res.status(404).json({ error: 'Semester not found' });
  }

  try {
    const { runComparison } = require('./compare_backup');
    const result = runComparison(semester.name);
    if (!result) {
      return res.status(500).json({ error: 'Comparison failed to run' });
    }
    
    // Read the report file to return it to the client
    const reportText = fs.readFileSync(result.reportPath, 'utf-8');
    res.json({
      success: true,
      reportPath: result.reportPath,
      summary: result.summary,
      reportText
    });
  } catch (err) {
    console.error('Error running comparison:', err.message);
    res.status(500).json({ error: `比對執行出錯: ${err.message}` });
  }
});

// Proxy thumbnail requests to avoid 403 expired links and bypass client CORS
app.get('/api/proxy-thumbnail', async (req, res) => {
  const { semesterName, folderId, fileId, size } = req.query;
  if (!semesterName || !folderId || !fileId) {
    return res.status(400).send('Missing parameters');
  }

  try {
    const config = loadConfig();
    const { googleApiKey } = config;
    if (!googleApiKey) {
      return res.status(400).send('Google API Key not configured');
    }

    const semData = loadSemesterData(semesterName);
    const folder = semData.folders.find(f => f.id === folderId);
    let image = folder ? folder.images.find(img => img.id === fileId) : null;
    let isVideoFile = false;
    if (!image && folder && folder.videos) {
      image = folder.videos.find(vid => vid.id === fileId);
      if (image) {
        isVideoFile = true;
      }
    }
    if (!image) {
      return res.status(404).send('Image or video not found');
    }

    // Serve local backup file directly if it exists to save bandwidth and handle offline/archived states
    if (config.backupPath && folder) {
      const localFilePath = path.join(config.backupPath, semesterName, folder.name, image.name);
      if (fs.existsSync(localFilePath)) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.sendFile(localFilePath);
      }
    }

    const targetSize = size === '1000' ? '=s1000' : '=s300';
    let downloadUrl = image.thumbnailLink;
    if (downloadUrl) {
      downloadUrl = downloadUrl.replace(/=s\d+/, targetSize);
    } else {
      downloadUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&key=${googleApiKey}&supportsAllDrives=true`;
    }

    let imgRes;
    try {
      imgRes = await axios.get(downloadUrl, { responseType: 'arraybuffer', timeout: 15000 });
    } catch (err) {
      if (err.response && err.response.status === 403) {
        console.warn(`Proxy-thumbnail: Expired URL for ${fileId}. Refreshing thumbnailLink...`);
        const metaUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?fields=thumbnailLink&key=${googleApiKey}&supportsAllDrives=true`;
        const metaRes = await axios.get(metaUrl);
        const freshLink = metaRes.data.thumbnailLink;
        if (freshLink) {
          await runSerialized(semesterName, async () => {
            const freshSemData = loadSemesterData(semesterName);
            const freshFolder = freshSemData.folders.find(f => f.id === folderId);
            let freshImage = null;
            if (freshFolder) {
              if (isVideoFile) {
                freshImage = freshFolder.videos ? freshFolder.videos.find(vid => vid.id === fileId) : null;
              } else {
                freshImage = freshFolder.images ? freshFolder.images.find(img => img.id === fileId) : null;
              }
            }
            if (freshImage) {
              freshImage.thumbnailLink = freshLink;
              saveSemesterData(semesterName, freshSemData);
            }
          });
          downloadUrl = freshLink.replace(/=s\d+/, targetSize);
          imgRes = await axios.get(downloadUrl, { responseType: 'arraybuffer', timeout: 15000 });
        } else {
          throw new Error('Fresh thumbnail link is empty');
        }
      } else {
        throw err;
      }
    }

    res.setHeader('Content-Type', imgRes.headers['content-type'] || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400'); // Cache for 1 day
    return res.send(imgRes.data);
  } catch (err) {
    console.error(`Proxy-thumbnail error for ${fileId}:`, err.message);
    // Fallback to references placeholder or transparent 1x1 png if download fails
    try {
      const placeholderPath = path.join(__dirname, 'public', 'references', 'placeholder.png');
      if (fs.existsSync(placeholderPath)) {
        return res.sendFile(placeholderPath);
      }
    } catch (_) { }
    return res.status(500).send('Error loading image');
  }
});

// Update individual image isJim and analyzed tags in database
app.post('/api/update-image-tag', async (req, res) => {
  const { semesterId, folderName, fileId, isJim, analyzed } = req.body;
  const config = loadConfig();
  const semester = config.semesters.find(s => s.id === semesterId);
  if (!semester) {
    return res.status(404).json({ error: '找不到該學期資料' });
  }

  try {
    await runSerialized(semester.name, async () => {
      const semData = loadSemesterData(semester.name);
      const folder = semData.folders.find(f => f.name === folderName);
      if (folder) {
        const image = folder.images.find(img => img.id === fileId);
        if (image) {
          image.isJim = isJim;
          if (analyzed !== undefined) {
            image.analyzed = analyzed;
          }
          saveSemesterData(semester.name, semData);
        } else {
          throw new Error('找不到該照片項目');
        }
      } else {
        throw new Error('找不到該活動資料夾');
      }
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Analyze a single photo using Python InsightFace
app.post('/api/analyze-photo', async (req, res) => {
  const { semesterName, folderId, fileId } = req.body;
  const config = loadConfig();
  const { googleApiKey } = config;

  if (!googleApiKey) {
    return res.status(400).json({ error: '請先在設定中設定 Google API Key' });
  }

  // Load semester database to search for the image meta
  const semData = loadSemesterData(semesterName);
  const folder = semData.folders.find(f => f.id === folderId);
  const image = folder ? folder.images.find(img => img.id === fileId) : null;
  if (!image) {
    return res.status(404).json({ error: '找不到該照片資訊' });
  }

  const tempFilePath = path.join(__dirname, `temp_${fileId}.jpg`);

  try {
    // 1. Check if we have reference images
    const refFiles = fs.readdirSync(REFERENCES_DIR);
    if (refFiles.length === 0) {
      return res.status(400).json({ error: '尚未同步 Jim 的參考相片，請先進行參考相片同步' });
    }

    // 2. Download the high resolution thumbnail to avoid 403 error
    let downloadUrl = image.thumbnailLink;
    if (downloadUrl) {
      downloadUrl = downloadUrl.replace(/=s\d+/, '=s1000');
    } else {
      downloadUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&key=${googleApiKey}&supportsAllDrives=true`;
    }

    let imageResponse;
    try {
      console.log(`Downloading target image for analysis (high-res thumbnail): ${fileId}`);
      imageResponse = await axios.get(downloadUrl, {
        responseType: 'arraybuffer',
        timeout: 30000 // 30 sec timeout
      });
    } catch (downloadErr) {
      if (downloadErr.response && downloadErr.response.status === 403) {
        console.warn(`Analyze-photo: Expired cached URL for ${fileId}. Fetching fresh thumbnailLink...`);
        try {
          const metaUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?fields=thumbnailLink&key=${googleApiKey}&supportsAllDrives=true`;
          const metaRes = await axios.get(metaUrl);
          const freshLink = metaRes.data.thumbnailLink;
          if (freshLink) {
            await runSerialized(semesterName, async () => {
              const freshSemData = loadSemesterData(semesterName);
              const freshFolder = freshSemData.folders.find(f => f.id === folderId);
              const freshImage = freshFolder ? freshFolder.images.find(img => img.id === fileId) : null;
              if (freshImage) {
                freshImage.thumbnailLink = freshLink;
                saveSemesterData(semesterName, freshSemData);
              }
            });
            downloadUrl = freshLink.replace(/=s\d+/, '=s1000');
            imageResponse = await axios.get(downloadUrl, {
              responseType: 'arraybuffer',
              timeout: 30000
            });
          } else {
            throw new Error('Fresh thumbnail link is empty');
          }
        } catch (freshErr) {
          console.warn(`Failed to refresh thumbnail URL. Falling back to alt=media download API: ${freshErr.message}`);
          downloadUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&key=${googleApiKey}&supportsAllDrives=true`;
          imageResponse = await axios.get(downloadUrl, {
            responseType: 'arraybuffer',
            timeout: 30000
          });
        }
      } else {
        throw downloadErr;
      }
    }

    // Save target image to temp path
    fs.writeFileSync(tempFilePath, imageResponse.data);

    // 3. Call python recognize.py script
    const { execFile } = require('child_process');
    const scriptPath = path.join(__dirname, 'recognize.py');
    const startTime = Date.now();

    execFile('python3', [scriptPath, REFERENCES_DIR, tempFilePath], async (error, stdout, stderr) => {
      const elapsedMs = Date.now() - startTime;

      // Clean up temp file
      if (fs.existsSync(tempFilePath)) {
        try {
          fs.unlinkSync(tempFilePath);
        } catch (unlinkErr) {
          console.error('Error deleting temp file:', unlinkErr.message);
        }
      }

      if (error) {
        console.error('Python execution error:', stderr || error.message);
        return res.status(500).json({ error: `本機 AI 辨識出錯: ${stderr || error.message}` });
      }

      try {
        console.log('Python output:', stdout.trim());
        const lines = stdout.trim().split('\n');
        const jsonLine = lines.find(line => line.trim().startsWith('{') && line.trim().endsWith('}'));
        if (!jsonLine) {
          throw new Error('無法從 Python 輸出中找到 JSON 比對結果');
        }
        const analysisResult = JSON.parse(jsonLine.trim());

        if (analysisResult.error) {
          return res.status(500).json({ error: `AI 辨識錯誤: ${analysisResult.error}` });
        }

        let maxSim = 0.0;
        if (analysisResult.faces && analysisResult.faces.length > 0) {
          maxSim = Math.max(...analysisResult.faces.map(f => f.similarity));
        }

        await runSerialized(semesterName, async () => {
          const freshSemData = loadSemesterData(semesterName);
          const freshFolder = freshSemData.folders.find(f => f.id === folderId);
          const freshImage = freshFolder ? freshFolder.images.find(img => img.id === fileId) : null;
          if (freshImage) {
            freshImage.analyzed = true;
            freshImage.isJim = analysisResult.download;
            freshImage.targetSize = analysisResult.targetSize || null;
            freshImage.faces = analysisResult.faces || [];
            freshImage.elapsedMs = elapsedMs;
            freshImage.similarity = maxSim;
            saveSemesterData(semesterName, freshSemData);
            console.log(`Saved AI results for ${freshImage.name} in semester ${semesterName}.json`);
          }
        });

        analysisResult.elapsedMs = elapsedMs;
        res.json({ success: true, result: analysisResult });
      } catch (parseErr) {
        console.error('Failed to parse Python output:', stdout, parseErr);
        res.status(500).json({ error: `解析 AI 辨識結果失敗: ${parseErr.message}` });
      }
    });

  } catch (error) {
    // Clean up temp file if download failed
    if (fs.existsSync(tempFilePath)) {
      try {
        fs.unlinkSync(tempFilePath);
      } catch (unlinkErr) { }
    }
    console.error('Error downloading/analyzing photo:', error.message);
    res.status(500).json({ error: `AI 辨識下載相片失敗: ${error.message}` });
  }
});

// Mark single file as downloaded
app.post('/api/mark-downloaded', async (req, res) => {
  const { semesterName, folderId, fileId, isVideo } = req.body;
  try {
    let success = false;
    await runSerialized(semesterName, async () => {
      const semData = loadSemesterData(semesterName);
      const folder = semData.folders.find(f => f.id === folderId);
      if (folder) {
        const list = isVideo ? folder.videos : folder.images;
        const file = list.find(item => item.id === fileId);
        if (file) {
          file.downloaded = true;
          saveSemesterData(semesterName, semData);
          success = true;
        }
      }
    });
    if (success) {
      return res.json({ success: true });
    }
    res.status(404).json({ error: '找不到該檔案以標記為已下載' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Start backup task and sync download states back to database
app.post('/api/backup', async (req, res) => {
  const { semesterId, filesToDownload } = req.body; // array of { fileId, fileName, folderName, isVideo }
  const config = loadConfig();
  const { googleApiKey, backupPath } = config;

  if (!googleApiKey) {
    return res.status(400).json({ error: '請填入 Google API Key' });
  }

  if (!backupPath) {
    return res.status(400).json({ error: '請設定本地備份路徑' });
  }

  const semester = config.semesters.find(s => s.id === semesterId);
  if (!semester) {
    return res.status(404).json({ error: '找不到該學期資料' });
  }

  const taskId = `task_${Date.now()}`;

  // Initialize task progress
  backupTasks[taskId] = {
    taskId,
    semesterName: semester.name,
    totalFiles: filesToDownload.length,
    downloadedCount: 0,
    failedCount: 0,
    currentFile: '',
    status: 'running', // running, completed, failed, cancelled
    logs: [],
    progress: 0
  };

  // Start downloading in background with retry logic
  (async () => {
    const task = backupTasks[taskId];
    const log = (msg) => {
      console.log(`[Backup ${taskId}] ${msg}`);
      task.logs.push(`[${new Date().toLocaleTimeString()}] ${msg}`);
    };

    log(`開始備份學期: ${semester.name}，預計下載 ${task.totalFiles} 個檔案`);

    const baseBackupDir = path.resolve(backupPath, semester.name);
    if (!fs.existsSync(baseBackupDir)) {
      fs.mkdirSync(baseBackupDir, { recursive: true });
    }

    let consecutiveFailures = 0;
    const MAX_CONSECUTIVE_FAILURES = 3;

    for (const file of filesToDownload) {
      if (task.status === 'cancelled') {
        log(`備份已被使用者手動中止`);
        break;
      }

      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        log(`[自動中止] 偵測到連續 ${MAX_CONSECUTIVE_FAILURES} 個檔案下載失敗（可能已達 Google 雲端硬碟流量限制或 API 額度上限）。為避免頻繁請求，系統已自動中止下載，請等候片刻再試。`);
        task.status = 'failed';
        break;
      }

      let downloadSuccess = false;
      let attempt = 0;
      const maxAttempts = 3;

      while (!downloadSuccess && attempt < maxAttempts) {
        if (task.status === 'cancelled') {
          break;
        }

        attempt++;
        try {
          task.currentFile = file.fileName;
          if (attempt > 1) {
            log(`正在重試下載 (${attempt}/${maxAttempts}): ${file.folderName}/${file.fileName}`);
            await new Promise(r => setTimeout(r, 2000)); // wait 2s between retries
          } else {
            log(`正在下載: ${file.folderName}/${file.fileName}`);
          }

          const folderPath = path.join(baseBackupDir, file.folderName);
          if (!fs.existsSync(folderPath)) {
            fs.mkdirSync(folderPath, { recursive: true });
          }

          const destFilePath = path.join(folderPath, file.fileName);

          // Google Drive alt=media download url
          const downloadUrl = `https://www.googleapis.com/drive/v3/files/${file.fileId}?alt=media&key=${googleApiKey}&supportsAllDrives=true`;
          const writer = fs.createWriteStream(destFilePath);

          const response = await axios({
            url: downloadUrl,
            method: 'GET',
            responseType: 'stream',
            timeout: 60000 // 60s timeout for large files
          });

          await new Promise((resolve, reject) => {
            response.data.pipe(writer);
            let error = null;
            writer.on('error', err => {
              error = err;
              writer.close();
              reject(err);
            });
            writer.on('close', () => {
              if (!error) {
                resolve();
              }
            });
          });

          // Compress image if not video and not keepOriginal
          if (!file.isVideo && !file.keepOriginal) {
            log(`正在壓縮相片: ${file.fileName}...`);
            await new Promise((resolveCompress) => {
              const { execFile } = require('child_process');
              execFile('python3', [
                '-c',
                `import sys; from PIL import Image; img = Image.open(sys.argv[1]); img.thumbnail((1600, 1600)); img.save(sys.argv[1], quality=80, optimize=True)`
                , destFilePath
              ], (err, stdout, stderr) => {
                if (err) {
                  log(`相片壓縮失敗: ${file.fileName} - 錯誤: ${stderr || err.message}`);
                } else {
                  log(`相片壓縮完成: ${file.fileName}`);
                }
                resolveCompress();
              });
            });
          }

          // Update downloaded status in database incrementally and safely using runSerialized lock
          await runSerialized(semester.name, async () => {
            const freshSemData = loadSemesterData(semester.name);
            const folder = freshSemData.folders.find(f => f.name === file.folderName);
            if (folder) {
              const list = file.isVideo ? folder.videos : folder.images;
              const mediaItem = list.find(item => item.id === file.fileId);
              if (mediaItem) {
                mediaItem.downloaded = true;
                // Update file localSize to reflect actual size on local disk after download/compression
                try {
                  const stats = fs.statSync(destFilePath);
                  mediaItem.localSize = stats.size.toString();
                } catch (statErr) {
                  console.error(`Failed to get size of ${destFilePath}:`, statErr.message);
                }
                saveSemesterData(semester.name, freshSemData);
              }
            }
          });

          task.downloadedCount++;
          task.progress = Math.round((task.downloadedCount + task.failedCount) / task.totalFiles * 100);
          log(`成功下載: ${file.fileName}`);
          downloadSuccess = true;
          consecutiveFailures = 0; // 重設連續失敗計數
        } catch (err) {
          console.error(`Download attempt ${attempt} failed for ${file.fileName}:`, err.message);
          if (attempt >= maxAttempts) {
            task.failedCount++;
            task.progress = Math.round((task.downloadedCount + task.failedCount) / task.totalFiles * 100);
            log(`下載失敗: ${file.fileName} - 錯誤: ${err.message}`);
            consecutiveFailures++; // 累加連續失敗計數
          }
        }
      }
    }

    if (task.status === 'failed') {
      task.currentFile = '';
      log(`備份因多次下載失敗已自動中止。`);
    } else if (task.status === 'cancelled') {
      task.currentFile = '';
      log(`備份已手動中止。`);
    } else {
      task.status = 'completed';
      task.currentFile = '';
      log(`備份完成！成功: ${task.downloadedCount}，失敗: ${task.failedCount}`);
    }
  })();

  res.json({ success: true, taskId });
});

// Cancel active backup task
app.post('/api/backup/cancel/:taskId', (req, res) => {
  const { taskId } = req.params;
  const task = backupTasks[taskId];
  if (!task) {
    return res.status(404).json({ error: '找不到該備份任務' });
  }
  if (task.status === 'running') {
    task.status = 'cancelled';
    task.logs.push(`[${new Date().toLocaleTimeString()}] 使用者已點擊中止備份，正在停止程序...`);
    res.json({ success: true, message: '已發送中止請求' });
  } else {
    res.json({ success: false, message: '任務已非執行狀態，無法中止' });
  }
});

// Refresh folder thumbnails in bulk using a single Google Drive list query
app.post('/api/refresh-folder-thumbnails', async (req, res) => {
  const { semesterName, folderId } = req.body;
  const config = loadConfig();
  const { googleApiKey } = config;

  if (!googleApiKey || !semesterName || !folderId) {
    return res.status(400).json({ error: 'Missing parameters or API Key' });
  }

  try {
    console.log(`Refreshing thumbnails in bulk for folder: ${folderId}`);
    const files = await listFilesInFolder(folderId, googleApiKey);
    const semData = loadSemesterData(semesterName);
    const folder = semData.folders.find(f => f.id === folderId);

    if (folder) {
      const driveMap = new Map();
      files.forEach(f => driveMap.set(f.id, f.thumbnailLink));

      let updatedCount = 0;
      folder.images.forEach(img => {
        const freshLink = driveMap.get(img.id);
        if (freshLink && img.thumbnailLink !== freshLink) {
          img.thumbnailLink = freshLink;
          updatedCount++;
        }
      });

      folder.videos.forEach(vid => {
        const freshLink = driveMap.get(vid.id);
        if (freshLink && vid.thumbnailLink !== freshLink) {
          vid.thumbnailLink = freshLink;
          updatedCount++;
        }
      });

      if (updatedCount > 0) {
        saveSemesterData(semesterName, semData);
        console.log(`Bulk refreshed ${updatedCount} thumbnails in ${folder.name}`);
      }
    }

    return res.json({ success: true, folder });
  } catch (err) {
    console.error('Error refreshing folder thumbnails:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

// 7. Get backup task status
app.get('/api/backup/status/:taskId', (req, res) => {
  const { taskId } = req.params;
  const task = backupTasks[taskId];
  if (!task) {
    return res.status(404).json({ error: '找不到該備份任務' });
  }
  res.json(task);
});

app.listen(PORT, () => {
  console.log(`Server is running locally at http://localhost:${PORT}`);
});
