const fs = require("fs");
const path = require("path");

const projectRoot = path.resolve(__dirname, "..");
const packageJsonPath = path.join(projectRoot, "package.json");
const packageLockPath = path.join(projectRoot, "package-lock.json");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function lockVersion(lock, packageName) {
  const packages = lock.packages || {};
  const nodeModulePath = `node_modules/${packageName}`;
  return packages[nodeModulePath] && packages[nodeModulePath].version
    ? packages[nodeModulePath].version
    : null;
}

function manifestSpec(manifest, packageName) {
  return (
    (manifest.dependencies && manifest.dependencies[packageName]) ||
    (manifest.devDependencies && manifest.devDependencies[packageName]) ||
    null
  );
}

function npmVersionFromUserAgent() {
  const userAgent = process.env.npm_config_user_agent || "";
  const match = userAgent.match(/npm\/([^\s]+)/);
  return match ? match[1] : "unknown";
}

const manifest = readJson(packageJsonPath);
const lock = readJson(packageLockPath);

const tracked = [
  "electron",
  "@electron-forge/cli",
  "@electron-forge/maker-squirrel",
  "@electron-forge/maker-zip",
  "@electron/rebuild",
  "@electron/node-gyp",
  "node-pty",
  "xterm",
  "tar",
  "tmp",
  "make-fetch-happen",
];

const dependencies = tracked.reduce((acc, name) => {
  acc[name] = {
    manifestSpec: manifestSpec(manifest, name),
    lockVersion: lockVersion(lock, name),
    present: Boolean(lockVersion(lock, name)),
  };
  return acc;
}, {});

const required = ["electron", "node-pty", "xterm", "@electron-forge/cli"];
const requiredPresence = required.reduce((acc, name) => {
  acc[name] = dependencies[name] ? dependencies[name].present : false;
  return acc;
}, {});

const matrix = {
  project: manifest.name || "unknown",
  version: manifest.version || "unknown",
  nodeVersion: process.version,
  npmVersion: npmVersionFromUserAgent(),
  dependencyCount: {
    production: Object.keys(manifest.dependencies || {}).length,
    development: Object.keys(manifest.devDependencies || {}).length,
  },
  dependencies,
  requiredPresence,
  readOnly: true,
  riskNotes: [
    "electron is the direct runtime shell dependency and current audit remediation points to a semver-major upgrade.",
    "node-pty is a native module and must be rebuilt against the Electron ABI after Electron changes.",
    "@electron-forge/cli pulls packaging and rebuild tooling, including @electron/rebuild and @electron/node-gyp.",
    "xterm is currently not an npm audit source in this project but remains part of renderer verification.",
  ],
};

console.log(JSON.stringify(matrix, null, 2));
