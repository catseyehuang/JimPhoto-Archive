const fs = require('fs');
const path = require('path');

const CONFIG_PATH = path.join(__dirname, 'config_global.json');

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function runComparison(targetSemesterName = null) {
  console.log('==================================================');
  console.log('   Jim 雲端與本地備份檔案比對工具');
  console.log('==================================================');

  if (!fs.existsSync(CONFIG_PATH)) {
    console.error(`錯誤：找不到設定檔 config_global.json`);
    return null;
  }

  let config;
  try {
    config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
  } catch (err) {
    console.error(`錯誤：讀取設定檔失敗: ${err.message}`);
    return null;
  }

  const { backupPath, semesters } = config;
  if (!backupPath) {
    console.error(`錯誤：設定檔中未設定備份路徑 (backupPath)`);
    return null;
  }

  if (!semesters || semesters.length === 0) {
    console.error(`錯誤：設定檔中無任何學期設定`);
    return null;
  }

  // Determine which semester to compare
  let semester = null;
  if (targetSemesterName) {
    semester = semesters.find(s => s.name === targetSemesterName || s.id === targetSemesterName);
  } else {
    // Default to the first semester
    semester = semesters[0];
  }

  if (!semester) {
    console.error(`錯誤：找不到指定的學期：${targetSemesterName || semesters[0].name}`);
    return null;
  }

  console.log(`正在比對學期：${semester.name}`);
  console.log(`本地備份路徑：${backupPath}`);

  const semDbPath = path.join(__dirname, 'semesters', `${semester.filename}.json`);
  if (!fs.existsSync(semDbPath)) {
    console.error(`錯誤：找不到該學期的資料庫檔案: ${semDbPath}`);
    return null;
  }

  let dbData;
  try {
    dbData = JSON.parse(fs.readFileSync(semDbPath, 'utf-8'));
  } catch (err) {
    console.error(`錯誤：讀取學期資料庫失敗: ${err.message}`);
    return null;
  }

  const semDirPath = path.join(backupPath, semester.name);
  if (!fs.existsSync(semDirPath)) {
    console.warn(`警告：地端尚未建立此學期的備份資料夾：${semDirPath}`);
  }

  const reportLines = [];
  const logLine = (msg) => {
    console.log(msg);
    reportLines.push(msg);
  };

  logLine(`比對時間: ${new Date().toLocaleString()}`);
  logLine(`學期資料: ${semester.name}`);
  logLine(`--------------------------------------------------`);

  let totalCloudFiles = 0;
  let totalLocalFiles = 0;
  let missingFiles = [];
  let sizeMismatches = [];
  let matches = 0;

  const folders = dbData.folders || [];
  folders.forEach(folder => {
    const localFolderDir = path.join(semDirPath, folder.name);
    const mediaList = [...(folder.images || []), ...(folder.videos || [])];

    mediaList.forEach(item => {
      totalCloudFiles++;
      const localFilePath = path.join(localFolderDir, item.name);

      if (!fs.existsSync(localFilePath)) {
        missingFiles.push({
          folderName: folder.name,
          fileName: item.name,
          cloudSize: parseFloat(item.size || 0),
          id: item.id
        });
      } else {
        totalLocalFiles++;
        let localSizeBytes = 0;
        try {
          localSizeBytes = fs.statSync(localFilePath).size;
        } catch (e) {
          // ignore
        }

        const cloudSizeBytes = parseFloat(item.size || 0);

        if (localSizeBytes !== cloudSizeBytes) {
          sizeMismatches.push({
            folderName: folder.name,
            fileName: item.name,
            cloudSize: cloudSizeBytes,
            localSize: localSizeBytes,
            ratio: cloudSizeBytes > 0 ? (localSizeBytes / cloudSizeBytes * 100).toFixed(1) : 0
          });
        } else {
          matches++;
        }
      }
    });
  });

  logLine(`📊 統計數據摘要：`);
  logLine(`- 雲端檔案總數：${totalCloudFiles} 個`);
  logLine(`- 本地實體檔案數：${totalLocalFiles} 個`);
  logLine(`- 大小完全一致數：${matches} 個`);
  logLine(`- 缺失（未下載）數：${missingFiles.length} 個`);
  logLine(`- 大小不一致（已壓縮或不完全）數：${sizeMismatches.length} 個`);
  logLine(`--------------------------------------------------`);

  if (missingFiles.length > 0) {
    logLine(`🚨 缺失檔案清單（共 ${missingFiles.length} 個檔案尚未下載）：`);
    missingFiles.forEach((file, idx) => {
      logLine(`  [${idx + 1}] 資料夾: ${file.folderName} | 檔案: ${file.fileName} | 雲端大小: ${formatBytes(file.cloudSize)}`);
    });
    logLine(`--------------------------------------------------`);
  } else {
    logLine(`✅ 恭喜！本地無任何缺失檔案。`);
    logLine(`--------------------------------------------------`);
  }

  if (sizeMismatches.length > 0) {
    logLine(`⚠️ 檔案大小不一致清單（共 ${sizeMismatches.length} 個，多為圖片壓縮或下載未完畢）：`);
    sizeMismatches.forEach((file, idx) => {
      logLine(`  [${idx + 1}] 資料夾: ${file.folderName} | 檔案: ${file.fileName}`);
      logLine(`       雲端大小 (size)：     ${formatBytes(file.cloudSize)}`);
      logLine(`       本地大小 (localSize)：${formatBytes(file.localSize)} (為雲端的 ${file.ratio}%)`);
    });
    logLine(`--------------------------------------------------`);
  } else {
    logLine(`✅ 所有已下載檔案的大小與雲端完全一致。`);
    logLine(`--------------------------------------------------`);
  }

  const reportText = reportLines.join('\n');
  const reportPath = path.join(__dirname, 'compare_report.txt');
  fs.writeFileSync(reportPath, reportText, 'utf-8');
  console.log(`比對報告已成功儲存至: ${reportPath}`);

  return {
    success: true,
    reportPath,
    summary: {
      totalCloudFiles,
      totalLocalFiles,
      missingCount: missingFiles.length,
      mismatchCount: sizeMismatches.length,
      matches
    },
    missingFiles,
    sizeMismatches
  };
}

// Support running directly from CLI: node compare_backup.js [SemesterName]
if (require.main === module) {
  const arg = process.argv[2];
  runComparison(arg);
}

module.exports = { runComparison };
