const { app, BrowserWindow, ipcMain, safeStorage } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { autoUpdater } = require("electron-updater");
const net = require("node:net");

const STORE_DIR = path.join(app.getPath("userData"), "secure");
const REFRESH_FILE = path.join(STORE_DIR, "refresh.enc");

let mainWindow = null;

function ensureStore() {
  fs.mkdirSync(STORE_DIR, { recursive: true });
}

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("updater:status", payload);
  }
}

function setupAutoUpdater() {
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("checking-for-update", () => {
    sendUpdateStatus({ status: "checking" });
  });

  autoUpdater.on("update-available", (info) => {
    sendUpdateStatus({
      status: "available",
      version: info.version,
      releaseNotes: typeof info.releaseNotes === "string" ? info.releaseNotes : undefined
    });
  });

  autoUpdater.on("update-not-available", () => {
    sendUpdateStatus({ status: "up-to-date", version: app.getVersion() });
  });

  autoUpdater.on("download-progress", (p) => {
    sendUpdateStatus({ status: "downloading", percent: Math.round(p.percent) });
  });

  autoUpdater.on("update-downloaded", (info) => {
    sendUpdateStatus({
      status: "downloaded",
      version: info.version,
      releaseNotes: typeof info.releaseNotes === "string" ? info.releaseNotes : undefined
    });
  });

  autoUpdater.on("error", (err) => {
    sendUpdateStatus({ status: "error", message: err?.message || "Update check failed" });
  });

  setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 5000);
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 4 * 60 * 60 * 1000);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: "#f5f6f4",
    title: "SarvaOS POS",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (!app.isPackaged) {
    mainWindow.loadURL("http://localhost:3001");
    mainWindow.webContents.openDevTools({ mode: "detach" });

    mainWindow.webContents.on("before-input-event", (event, input) => {
      if (
        input.key === "F12" ||
        (input.control && input.shift && input.key.toLowerCase() === "i")
      ) {
        mainWindow.webContents.toggleDevTools();
        event.preventDefault();
      }
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, "../out/index.html"));
  }
}

ipcMain.handle("secure-store:set-refresh", async (_event, token) => {
  if (typeof token !== "string" || !token) throw new Error("Invalid refresh token");
  if (!safeStorage.isEncryptionAvailable()) throw new Error("OS secure storage is unavailable");
  ensureStore();
  fs.writeFileSync(REFRESH_FILE, safeStorage.encryptString(token));
  return true;
});

ipcMain.handle("secure-store:get-refresh", async () => {
  if (!fs.existsSync(REFRESH_FILE)) return null;
  if (!safeStorage.isEncryptionAvailable()) throw new Error("OS secure storage is unavailable");
  return safeStorage.decryptString(fs.readFileSync(REFRESH_FILE));
});

ipcMain.handle("secure-store:clear-refresh", async () => {
  if (fs.existsSync(REFRESH_FILE)) fs.unlinkSync(REFRESH_FILE);
  return true;
});

ipcMain.handle("device:get-id", async () => {
  const idFile = path.join(app.getPath("userData"), "device-id");
  ensureStore();
  if (fs.existsSync(idFile)) return fs.readFileSync(idFile, "utf8").trim();
  const id = crypto.randomUUID();
  fs.writeFileSync(idFile, id, { mode: 0o600 });
  return id;
});

ipcMain.handle("lease:verify", async (_event, { payload, signature, publicKeyPem }) => {
  try {
    const pem = String(publicKeyPem || "").replace(/\\n/g, "\n").trim();
    if (!pem) return false;
    const publicKey = crypto.createPublicKey(pem);
    return crypto.verify(
      null,
      Buffer.from(String(payload || "")),
      publicKey,
      Buffer.from(String(signature || ""), "base64url")
    );
  } catch (err) {
    console.error("lease:verify failed:", err);
    return false;
  }
});

ipcMain.handle("app:get-version", async () => app.getVersion());

ipcMain.handle("updater:check", async () => {
  if (!app.isPackaged) {
    return { status: "dev", version: app.getVersion(), message: "Auto-update runs only in the installed .exe build." };
  }
  await autoUpdater.checkForUpdates();
  return { status: "checking", version: app.getVersion() };
});

ipcMain.handle("updater:install", async () => {
  if (app.isPackaged) {
    autoUpdater.quitAndInstall(false, true);
  }
  return true;
});

app.whenReady().then(() => {
  createWindow();
  setupAutoUpdater();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

ipcMain.handle("printer:list-os", async (event) => {
  return event.sender.getPrintersAsync();
});

ipcMain.handle("printer:print-raw-wifi", async (_event, { host, port = 9100, bytes }) => {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    socket.setTimeout(3500);
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error(`Printer timeout at ${host}:${port}`));
    });
    socket.on("error", (err) => {
      socket.destroy();
      reject(err);
    });
    socket.connect(Number(port), String(host), () => {
      socket.write(Buffer.from(bytes), () => {
        socket.end();
        resolve({ ok: true });
      });
    });
  });
});

ipcMain.handle("printer:print-os-silent", async (event, { deviceName, html }) => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise((resolve, reject) => {
      win.webContents.print(
        { silent: true, deviceName: deviceName || undefined, printBackground: true },
        (success, failureReason) => {
          if (success) resolve(true);
          else reject(new Error(failureReason || "Silent print failed"));
        }
      );
    });
    return { ok: true };
  } finally {
    win.close();
  }
});