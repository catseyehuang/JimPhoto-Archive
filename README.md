# JimPhoto-Archive (兒童成長相簿備份與人臉辨識助手)

這是一個基於 AI 人臉辨識與 Google Drive API 的相片備份與管理系統。主要用於從學校的 Google Drive 雲端共用相簿中，快速識別並下載特定孩子（主角）的照片與影片，為家長留存成長紀念。

## 系統架構圖

本系統由前端網頁介面、Node.js 後端服務、Python AI 辨識腳本以及 Google Drive 雲端 API 組成，架構關係如下：

```mermaid
graph TD
    subgraph Frontend ["瀏覽器前端 (HTML / CSS / JS)"]
        UI[使用者介面]
        CloudMode[雲端檢視模式]
        LocalMode[本地檢視模式]
        UI --> CloudMode
        UI --> LocalMode
    end

    subgraph Backend ["後端服務 (Node.js & Express)"]
        API[API 路由端點]
        Proxy[縮圖代理服務]
        DownloadScheduler[多執行緒下載排程器]
        ConfigHelper[設定檔讀寫 config_global.json]
        DBHelper[學期資料庫讀寫 semesters/*.json]
        
        API --> Proxy
        API --> DownloadScheduler
        API --> ConfigHelper
        API --> DBHelper
    end

    subgraph AIEngine ["AI 辨識引擎 (Python)"]
        PyScript[recognize.py]
        FaceRec[face_recognition / dlib]
        Pillow[Pillow 影像處理]
        
        PyScript --> FaceRec
        PyScript --> Pillow
    end

    subgraph External ["外部資源 & 本地儲存"]
        GDrive[("Google Drive 雲端相簿")]
        LocalFolder[("本地備份路徑")]
        RefFolder[("主角參考照片資料夾")]
    end

    %% Frontend to Backend
    CloudMode -- HTTP API / AJAX --> API
    LocalMode -- 本地靜態檔案與 API --> API

    %% Backend to External & Python
    Proxy -- 讀取快取 / 代理下載 --> GDrive
    DownloadScheduler -- 檔案下載 --> GDrive
    DownloadScheduler -- 儲存照片/影片 --> LocalFolder
    
    %% Python integration
    API -- child_process (execFile) --> PyScript
    PyScript -- 讀取相片比對 --> RefFolder
    PyScript -- 讀取與下載本地快取 --> GDrive
    PyScript -- 回傳辨識結果 JSON --> API
```

## 系統核心功能

1. **雲端模式 (Cloud Mode)**：
   - 透過 Google Drive API 掃描特定學期目錄下的所有活動資料夾。
   - 抓取相片與影片清單，並自動同步雲端檔案狀態。

2. **AI 人臉辨識 (Face Recognition)**：
   - 使用 AI 模型分析相片中的人臉。
   - 與指定的孩子（主角）參考照片進行特徵值相似度比對（設定相似度門檻值，預設為 `0.45`）。
   - 自動將主角相片標記為主角標記（`Jim`），其餘標記為 `其他`。支援手動切換標籤修正結果。

3. **靈活的備份機制**：
   - **一鍵全部備份**：依據 AI 辨識結果，將所有含主角的照片及影片一鍵排程下載到本機。
   - **單張照片重新下載**：卡片上提供「重新下載」功能，點擊後即刻重新下載並覆蓋本機檔案。
   - **壓縮優化**：預設對非主角照片進行壓縮儲存以節省空間（維持解析度在 1600x1600 內），對含主角的照片及影片則保存原始品質。

4. **本地檢視模式 (Local Mode)**：
   - 完全離線檢視本機已備份的學期檔案，提供極速的瀏覽體驗。
   - 在「全部活動資料夾」頁面下，一目了然整學期所有含主角的照片與影片。

## 技術棧

- **前端**：Vanilla HTML5, CSS3 (CSS 變數、網格/彈性排版), Vanilla JavaScript, Lucide Icons, Axios.
- **後端**：Node.js, Express, Axios (處理與 Google API 串接及多執行緒併發下載).
- **人臉辨識引擎**：Python (`face_recognition` 與 `PIL` 圖像庫) 進行高精度的臉部偵測與特徵對比。

---

## 安裝與設定說明

### 1. 環境需求
- **Node.js**：v16.0.0 或以上版本。
- **Python 3**：需安裝 `face_recognition` 與 `Pillow` 套件。
  ```bash
  pip3 install face_recognition Pillow
  ```

### 2. 設定檔
1. 複製設定範本檔案：
   ```bash
   cp dev/config_global.example.json dev/config_global.json
   ```
2. 編輯 `dev/config_global.json`，填入您的設定：
   - `geminiApiKey`：Gemini API Key（用作 AI 摘要或延伸功能）。
   - `googleApiKey`：您的 Google Drive API 金鑰（需啟用 Google Drive API）。
   - `backupPath`：本機備份儲存的絕對路徑（例如：`/Users/username/Pictures/JimBackup`）。
   - `jimReferenceFolderId`：放置孩子（主角）參考照片的本機絕對路徑（系統會自動讀取此資料夾的照片作為特徵比對來源）。
   - `semesters`：學期設定列表。
     - `id`：該學期在 Google Drive 上的資料夾 ID（從 Google Drive 網址中取得）。
     - `name`：學期名稱。
     - `filename`：本地資料庫儲存檔名。

---

## 啟動與執行

1. 進入專案的程式目錄：
   ```bash
   cd dev
   ```
2. 安裝 Node.js 依賴套件：
   ```bash
   npm install
   ```
3. 啟動伺服器：
   ```bash
   npm start
   ```
4. 在瀏覽器中開啟 `http://localhost:13124` 開始使用！
