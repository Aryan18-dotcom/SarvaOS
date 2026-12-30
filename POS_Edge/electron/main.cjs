const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net: electronNet,
  Notification,
  protocol,
  safeStorage,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const { autoUpdater } = require("electron-updater");
const net = require("node:net");

const APP_ID = "com.sarvainfotech.sarvaos-restro.pos";
const APP_SCHEME = "sarvaos";
const APP_HOST = "app";
const RENDERER_DIR = path.resolve(__dirname, "../out");
const STORE_DIR = path.join(app.getPath("userData"), "secure");
const REFRESH_FILE = path.join(STORE_DIR, "refresh.enc");
const ICON_ICO = path.join(__dirname, "../assets/logo.ico");
const ICON_PNG = path.join(__dirname, "../assets/logo.png");

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow = null;

function registerAppProtocol() {
  if (!fs.existsSync(path.join(RENDERER_DIR, "index.html"))) {
    throw new Error("The packaged POS UI is missing its exported index.html.");
  }

  return protocol.handle(APP_SCHEME, (request) => {
    const requestUrl = new URL(request.url);
    if (requestUrl.hostname !== APP_HOST) {
      return new Response("Not found", { status: 404 });
    }

    let pathname;
    try {
      pathname = decodeURIComponent(requestUrl.pathname);
    } catch {
      return new Response("Not found", { status: 404 });
    }
    if (pathname.includes("\0")) {
      return new Response("Not found", { status: 404 });
    }

    const filePath = path.resolve(
      RENDERER_DIR,
      `.${pathname === "/" ? "/index.html" : pathname}`
    );
    const relativePath = path.relative(RENDERER_DIR, filePath);
    if (
      relativePath === ".." ||
      relativePath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativePath) ||
      !fs.existsSync(filePath)
    ) {
      return new Response("Not found", { status: 404 });
    }

    return electronNet.fetch(pathToFileURL(filePath).toString());
  });
}

function getAppIcon() {
  if (process.platform === "win32" && fs.existsSync(ICON_ICO)) {
    return ICON_ICO;
  }
  if (fs.existsSync(ICON_PNG)) {
    return ICON_PNG;
  }
  return undefined;
}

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
      releaseNotes:
        typeof info.releaseNotes === "string" ? info.releaseNotes : undefined,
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
      releaseNotes:
        typeof info.releaseNotes === "string" ? info.releaseNotes : undefined,
    });
  });

  autoUpdater.on("error", (err) => {
    sendUpdateStatus({
      status: "error",
      message: err?.message || "Update check failed",
    });
  });

  setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 5000);
  setInterval(
    () => autoUpdater.checkForUpdates().catch(() => {}),
    4 * 60 * 60 * 1000
  );
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: "#f5f6f4",
    title: "SarvaOS-Restro",
    icon: getAppIcon(),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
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
    mainWindow.loadURL(`${APP_SCHEME}://${APP_HOST}/`);
  }
}

ipcMain.handle("secure-store:set-refresh", async (_event, token) => {
  if (typeof token !== "string" || !token) {
    throw new Error("Invalid refresh token");
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("OS secure storage is unavailable");
  }
  ensureStore();
  fs.writeFileSync(REFRESH_FILE, safeStorage.encryptString(token));
  return true;
});

ipcMain.handle("secure-store:get-refresh", async () => {
  if (!fs.existsSync(REFRESH_FILE)) return null;
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("OS secure storage is unavailable");
  }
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

ipcMain.handle(
  "lease:verify",
  async (_event, { payload, signature, publicKeyPem }) => {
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
  }
);

ipcMain.handle("app:get-version", async () => app.getVersion());

ipcMain.handle("updater:check", async () => {
  if (!app.isPackaged) {
    return {
      status: "dev",
      version: app.getVersion(),
      message: "Auto-update runs only in the installed .exe build.",
    };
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

// ---- Native OS System Notifications ----

ipcMain.handle("system:notify", async (_event, payload) => {
  const title = String(payload?.title || "SarvaOS-Restro Alert");
  const body = String(payload?.body || "");
  if (!Notification.isSupported()) return false;

  const note = new Notification({
    title,
    body,
    icon: getAppIcon(),
    silent: false,
  });

  note.on("click", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  note.show();
  return true;
});

if (process.platform === "win32") {
  app.setAppUserModelId(APP_ID);
}

app.whenReady()
  .then(async () => {
    if (app.isPackaged) await registerAppProtocol();
    createWindow();
    setupAutoUpdater();
  })
  .catch((error) => {
    console.error("Application startup failed:", error);
    dialog.showErrorBox(
      "SarvaOS POS could not start",
      error instanceof Error ? error.message : String(error)
    );
    app.quit();
  });

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// ---- Printer Enumeration & Live Discovery ----

ipcMain.handle("printer:list-os", async (event) => {
  return event.sender.getPrintersAsync();
});

// 1. Live Wired (USB / OS Installed) Printers
ipcMain.handle("printers:scan-wired", async (event) => {
  const list = await event.sender.getPrintersAsync();
  return list.map((p) => ({
    name: p.name,
    displayName: p.displayName || p.name,
    description: p.description || "",
    isDefault: Boolean(p.isDefault),
    status: p.status,
  }));
});

// 2. Live Wi-Fi / LAN Printer Scanner (probes TCP port 9100 on local /24 subnet)
ipcMain.handle("printers:scan-wifi", async (_event, customPort = 9100) => {
  const port = Number(customPort) || 9100;
  const interfaces = os.networkInterfaces();
  const prefixes = new Set();

  for (const name of Object.keys(interfaces)) {
    for (const info of interfaces[name] || []) {
      if (info.family === "IPv4" && !info.internal) {
        const parts = info.address.split(".");
        if (parts.length === 4) {
          prefixes.add(`${parts[0]}.${parts[1]}.${parts[2]}`);
        }
      }
    }
  }

  const fetchPrinterName = async (host) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 800);
    try {
      const res = await fetch(`http://${host}/DevMgmt/ProductConfigDyn.xml`, {
        signal: controller.signal,
      });
      if (res.ok) {
        const xml = await res.text();
        const match = xml.match(
          /<dd:MakeAndModel>(.*?)<\/dd:MakeAndModel>/i
        );
        if (match && match[1]) return match[1].trim();
      }
    } catch {
      // Ignore if printer doesn't expose HP XML
    } finally {
      clearTimeout(timer);
    }

    const controller2 = new AbortController();
    const timer2 = setTimeout(() => controller2.abort(), 600);
    try {
      const res = await fetch(`http://${host}/`, { signal: controller2.signal });
      if (res.ok) {
        const html = await res.text();
        const titleMatch = html.match(/<title[^>]*>(.*?)<\/title>/i);
        if (titleMatch && titleMatch[1]) {
          const clean = titleMatch[1].replace(/\s+/g, " ").trim();
          if (clean.length > 2 && clean.length < 80) return clean;
        }
      }
    } catch {
      // Thermal printers often have no web UI; keep fallback name
    } finally {
      clearTimeout(timer2);
    }

    return `Network Printer (${host})`;
  };

  const probe = (host) =>
    new Promise((resolve) => {
      const socket = new net.Socket();
      let done = false;
      const finish = (open) => {
        if (done) return;
        done = true;
        socket.destroy();
        resolve(open ? host : null);
      };
      socket.setTimeout(350);
      socket.once("connect", () => finish(true));
      socket.once("timeout", () => finish(false));
      socket.once("error", () => finish(false));
      socket.connect(port, host);
    });

  const openHosts = [];
  for (const prefix of prefixes) {
    const hosts = [];
    for (let i = 1; i <= 254; i++) hosts.push(`${prefix}.${i}`);

    for (let i = 0; i < hosts.length; i += 32) {
      const batch = hosts.slice(i, i + 32).map(probe);
      const results = await Promise.all(batch);
      for (const h of results) {
        if (h) openHosts.push(h);
      }
    }
  }

  return Promise.all(
    openHosts.map(async (host) => ({
      host,
      port,
      name: await fetchPrinterName(host),
    }))
  );
});

// 3. Live Bluetooth Devices (Windows paired/present BT devices via PowerShell)
ipcMain.handle("printers:scan-bluetooth", async () => {
  return new Promise((resolve) => {
    if (process.platform !== "win32") {
      return resolve([]);
    }
    const psCmd =
      "Get-PnpDevice -Class Bluetooth | Where-Object { $_.Status -eq 'OK' -and $_.FriendlyName } | Select-Object FriendlyName, InstanceId | ConvertTo-Json -Compress";
    execFile(
      "powershell.exe",
      ["-NoProfile", "-Command", psCmd],
      { timeout: 6000 },
      (err, stdout) => {
        if (err || !stdout.trim()) return resolve([]);
        try {
          const parsed = JSON.parse(stdout);
          const arr = Array.isArray(parsed) ? parsed : [parsed];
          resolve(
            arr.map((d) => ({
              name: d.FriendlyName,
              id: d.InstanceId,
            }))
          );
        } catch {
          resolve([]);
        }
      }
    );
  });
});

// ---- Printing ----

ipcMain.handle(
  "printer:print-raw-wifi",
  async (_event, { host, port = 9100, bytes }) => {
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
  }
);

ipcMain.handle("printer:print-os-silent", async (_event, { deviceName, html }) => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true },
  });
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