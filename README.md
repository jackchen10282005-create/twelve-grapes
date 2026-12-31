# 十二顆葡萄

跨年互動網頁：對著鏡頭張嘴、閉嘴，隔空吃掉 12 顆葡萄，許 12 個願望。
純靜態網頁，不需要後端，也不需要 build。

## 在自己電腦上測試

在這個資料夾執行，然後用瀏覽器打開 <http://localhost:8080>：

```bash
python3 -m http.server 8080
```

鏡頭只能在 `localhost` 或 `https://` 網址使用，直接點兩下 `index.html` 可能無法開啟鏡頭。
網址加上 `?debug` 會顯示偵測到的嘴唇輪廓和張嘴分數，方便調整。

## 部署到 GitHub Pages

1. 建立一個公開的 repository，把這個資料夾「裡面」的所有檔案放到最上層（`index.html` 要在根目錄）。
2. 到 Settings → Pages，Source 選 **Deploy from a branch**，Branch 選 **main**、資料夾選 **/ (root)**，按 Save。
3. 等一兩分鐘，網址是 `https://你的帳號.github.io/repository名稱/`。

## 檔案

| 檔案 | 內容 |
| --- | --- |
| `js/paint.js` | 水彩繪圖引擎：葡萄、葉子、果漬、邊框 |
| `js/game.js` | 流程、葡萄物理、特效、鏡頭降級 |
| `js/tracker.js` | 載入 MediaPipe、讀取嘴巴位置 |
| `js/sound.js` | 即時合成的音效 |
| `models/face_landmarker.task` | Google 的臉部模型（float16，版本 1） |

常調的數值：張嘴、閉嘴門檻在 `js/game.js` 的 `readCamera()`（`openScore > 0.5` 和 `> 0.3`）。

## 隱私

影像只在瀏覽器裡計算，不上傳也不儲存。`index.html` 的 Content-Security-Policy 限制了頁面能連線的網域。
MediaPipe 固定在 0.10.35，因為實際檢查的 1.4.0 和 1.5.0 版會把使用統計傳回 Google，0.10.35 沒有這段程式。升級前請留意。

臉部偵測使用 [MediaPipe](https://github.com/google-ai-edge/mediapipe)（Apache 2.0），字型是 Google Fonts 的 Chiron GoRound TC。
