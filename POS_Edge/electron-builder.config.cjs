/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: "com.sarvainfotech.sarvaos-restro.pos",
  productName: "SarvaOS-Restro",
  directories: {
    output: "release",
  },
  publish: {
    provider: "github",
    owner: "Aryan18-dotcom",
    repo: "SarvaOS",
  },
  files: [
    "out/**/*",
    "electron/**/*",
    "assets/**/*",
    "package.json",
  ],
  win: {
    target: ["nsis"],
    icon: "assets/logo.ico",
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    shortcutName: "SarvaOS-Restro",
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    deleteAppDataOnUninstall: false,
  },
  mac: {
    category: "public.app-category.business",
    target: ["dmg", "zip"],
    icon: "assets/logo.png",
  },
  linux: {
    category: "Utility",
    target: ["AppImage"],
    icon: "assets/logo.png",
  },
  artifactName: "${productName}-Setup-${version}.${ext}",
};