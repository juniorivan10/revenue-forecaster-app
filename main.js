const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');

let mainWindow;

// Path to Python forecaster
const getPythonPath = () => {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'python');
  }
  // Development: look for revenue-forecaster in parent directory
  return path.join(__dirname, '..', 'revenue-forecaster');
};

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#1a1a2e'
  });

  mainWindow.loadFile('index.html');

  // Open DevTools in development for debugging
  if (!app.isPackaged) {
    // mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// Handle folder selection for output
ipcMain.handle('select-output-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    title: 'Select Output Folder'
  });

  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths[0];
  }
  return null;
});

// Handle running the forecast
ipcMain.handle('run-forecast', async (event, options) => {
  const { sfPath, revPath, startDate, outputDir } = options;

  const pythonPath = getPythonPath();

  // Ensure output directory exists
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // Copy config.yaml to output dir if it doesn't exist there
  const configSrc = path.join(pythonPath, 'config.yaml');
  const configDest = path.join(outputDir, 'config.yaml');
  if (fs.existsSync(configSrc) && !fs.existsSync(configDest)) {
    fs.copyFileSync(configSrc, configDest);
  }

  return new Promise((resolve) => {
    const args = [
      '-m', 'src.cli',
      'run',
      '--sf', sfPath,
      '--rev', revPath,
      '--start', startDate,
      '--outdir', outputDir,
      '--config', configSrc,
      '--json-output'
    ];

    console.log('Running Python with args:', args);
    console.log('Working directory:', pythonPath);

    const pythonProcess = spawn('python3', args, {
      cwd: pythonPath,
      env: { ...process.env, PYTHONUNBUFFERED: '1' }
    });

    let stdout = '';
    let stderr = '';

    pythonProcess.stdout.on('data', (data) => {
      stdout += data.toString();
      console.log('Python stdout:', data.toString());
    });

    pythonProcess.stderr.on('data', (data) => {
      stderr += data.toString();
      console.log('Python stderr:', data.toString());
    });

    pythonProcess.on('close', (code) => {
      console.log('Python process exited with code:', code);
      console.log('Full stdout:', stdout);
      console.log('Full stderr:', stderr);

      if (code !== 0) {
        // Process failed - return error as resolved value (not rejected)
        resolve({
          error: `Process exited with code ${code}`,
          details: stderr || stdout || 'Unknown error',
          code: code
        });
        return;
      }

      // Try to parse JSON from stdout
      try {
        const jsonMatch = stdout.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const result = JSON.parse(jsonMatch[0]);
          resolve(result);
        } else {
          resolve({
            success: true,
            output: stdout,
            message: 'Forecast completed but no JSON output found'
          });
        }
      } catch (parseError) {
        resolve({
          error: 'Failed to parse output',
          details: parseError.message,
          stdout: stdout
        });
      }
    });

    pythonProcess.on('error', (err) => {
      console.log('Python process error:', err);
      resolve({
        error: 'Failed to start Python process',
        details: err.message
      });
    });
  });
});

// Get default output directory
ipcMain.handle('get-default-output-dir', () => {
  return path.join(app.getPath('documents'), 'DiDi');
});

// Save CSV file
ipcMain.handle('save-csv', async (event, content, defaultName) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Export CSV',
    defaultPath: defaultName || 'export.csv',
    filters: [{ name: 'CSV Files', extensions: ['csv'] }]
  });

  if (!result.canceled && result.filePath) {
    fs.writeFileSync(result.filePath, content, 'utf-8');
    return result.filePath;
  }
  return null;
});
