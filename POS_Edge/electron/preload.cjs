const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("sarvaDesktop", {
  setRefreshToken: (token) =>
    ipcRenderer.invoke("secure-store:set-refresh", token),
  getRefreshToken: () => ipcRenderer.invoke("secure-store:get-refresh"),
  clearRefreshToken: () => ipcRenderer.invoke("secure-store:clear-refresh"),
  getDeviceId: () => ipcRenderer.invoke("device:get-id"),
  verifyLease: (data) => ipcRenderer.invoke("lease:verify", data),
  getAppVersion: () => ipcRenderer.invoke("app:get-version"),
  checkForUpdates: () => ipcRenderer.invoke("updater:check"),
  installUpdate: () => ipcRenderer.invoke("updater:install"),
  showNotification: (payload) => ipcRenderer.invoke("system:notify", payload),
  onUpdateStatus: (cb) => {
    const listener = (_event, data) => cb(data);
    ipcRenderer.on("updater:status", listener);
    return () => ipcRenderer.removeListener("updater:status", listener);
  },
  listOsPrinters: () => ipcRenderer.invoke("printer:list-os"),
  scanWifiPrinters: (port = 9100) =>
    ipcRenderer.invoke("printers:scan-wifi", port),
  scanWiredPrinters: () => ipcRenderer.invoke("printers:scan-wired"),
  scanBluetoothPrinters: () => ipcRenderer.invoke("printers:scan-bluetooth"),
  printRawWifi: (payload) =>
    ipcRenderer.invoke("printer:print-raw-wifi", payload),
  printOsSilent: (payload) =>
    ipcRenderer.invoke("printer:print-os-silent", payload),
});